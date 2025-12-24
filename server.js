const express = require('express');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname)));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' }
});

// simple in-memory players map
const players = new Map();

io.on('connection', socket => {
  console.log('socket connected', socket.id);

  // register new player
  socket.on('join', (meta) => {
    players.set(socket.id, { id: socket.id, x: 0, y: 0, vx:0, vy:0, hp:100, meta: meta||{} });
    // send existing players to newcomer
    socket.emit('players', Array.from(players.values()));
    // notify others
    socket.broadcast.emit('playerJoined', players.get(socket.id));
  });

  socket.on('update', (st)=>{
    const p = players.get(socket.id);
    if(!p) return;
    p.x = st.x; p.y = st.y; p.vx = st.vx; p.vy = st.vy; p.hp = st.hp;
    // broadcast to others
    socket.broadcast.emit('playerUpdated', p);
  });

  socket.on('attack', (data)=>{
    // forward attack event to others
    socket.broadcast.emit('playerAttack', { id: socket.id, ...data });
  });

  socket.on('disconnect', ()=>{
    players.delete(socket.id);
    socket.broadcast.emit('playerLeft', socket.id);
    console.log('socket disconnected', socket.id);
  });
});

httpServer.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});
