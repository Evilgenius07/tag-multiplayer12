const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingTimeout: 30000 });

app.use(express.static(path.join(__dirname, 'public')));

const MAX_PLAYERS = 10;
const rooms = {}; // roomId -> { players: [{id,socketId,name,color,x,y,tag,score,ready}], timer, running, interval }
const matchQueue = []; // socket ids waiting

function makeId(){ return Math.random().toString(36).slice(2,9); }

function assignSpawnPos(i){
  const cx = 450, cy = 260, radius = 180;
  const angle = (i / MAX_PLAYERS) * Math.PI * 2;
  return { x: cx + Math.cos(angle)*radius, y: cy + Math.sin(angle)*radius };
}

io.on('connection', socket => {
  console.log('conn', socket.id);

  socket.on('joinLobby', (data, cb) => {
    socket.data.name = data.name || ('Player' + Math.floor(Math.random()*900+100));
    socket.data.color = data.color || '#90be6d';
    cb && cb(true);
    io.emit('lobbyInfo', { players: [] });
  });

  socket.on('createRoom', (options, cb) => {
    const room = makeId();
    rooms[room] = { players: [], timer: options.timer || 30, running:false, tickInterval:null };
    const spawn = assignSpawnPos(0);
    rooms[room].players.push({ id: socket.id, socketId: socket.id, name: socket.data.name || 'Host', color: socket.data.color || '#4AB', x: spawn.x, y: spawn.y, tag: false, score:0, ready:false });
    socket.join(room); socket.data.room = room;
    cb && cb(true, { room, index: 0, players: rooms[room].players, isHost:true, timer: rooms[room].timer });
    io.to(room).emit('roomUpdate', { players: rooms[room].players, roundTimer: rooms[room].timer });
  });

  socket.on('findMatch', (opts) => {
    if (!matchQueue.includes(socket.id)) matchQueue.push(socket.id);
    if (matchQueue.length >= 2){
      const room = makeId();
      rooms[room] = { players: [], timer: opts.timer || 30, running:false, tickInterval:null };
      let count = 0;
      while (matchQueue.length > 0 && count < MAX_PLAYERS){
        const sid = matchQueue.shift();
        const s = io.sockets.sockets.get(sid);
        if (!s) continue;
        const spawn = assignSpawnPos(count);
        rooms[room].players.push({ id: sid, socketId: sid, name: s.data.name || ('Player'+Math.floor(Math.random()*900)), color: s.data.color || '#'+Math.floor(Math.random()*16777215).toString(16), x: spawn.x, y: spawn.y, tag: false, score:0, ready:false });
        s.join(room);
        s.data.room = room;
        count++;
      }
      if (rooms[room].players.length > 0){
        const initial = Math.floor(Math.random()*rooms[room].players.length);
        rooms[room].players[initial].tag = true;
      }
      io.to(room).emit('roomJoined', { room, index: null, isHost:false, players: rooms[room].players, roundTimer: rooms[room].timer });
      setTimeout(()=>{
        if (rooms[room] && !rooms[room].running){
          startRoom(room, rooms[room].timer);
        }
      }, 3500);
    } else {
      socket.emit('lobbyInfo', { players: [`waiting:${matchQueue.length}`] });
    }
  });

  socket.on('cancelFind', ()=>{
    const idx = matchQueue.indexOf(socket.id);
    if (idx !== -1) matchQueue.splice(idx,1);
  });

  socket.on('joinRoom', (data, cb) => {
    const room = data.room;
    if (!rooms[room]) return cb && cb(false, 'Room not found');
    if (rooms[room].players.length >= MAX_PLAYERS) return cb && cb(false, 'Room full');
    const spawn = assignSpawnPos(rooms[room].players.length);
    const playerObj = { id: socket.id, socketId: socket.id, name: socket.data.name || ('Player'+Math.floor(Math.random()*900)), color: socket.data.color || '#'+Math.floor(Math.random()*16777215).toString(16), x: spawn.x, y: spawn.y, tag:false, score:0, ready:false };
    rooms[room].players.push(playerObj);
    socket.join(room); socket.data.room = room;
    cb && cb(true, { room, index: rooms[room].players.length-1, players: rooms[room].players, isHost: false, timer: rooms[room].timer });
    io.to(room).emit('roomUpdate', { players: rooms[room].players, roundTimer: rooms[room].timer });
  });

  socket.on('leaveRoom', (data) => {
    const room = data.room || socket.data.room;
    if (!room || !rooms[room]) return;
    rooms[room].players = rooms[room].players.filter(p => p.socketId !== socket.id);
    socket.leave(room); socket.data.room = null;
    io.to(room).emit('playerLeft', { msg: 'A player left', players: rooms[room].players });
    if (rooms[room].players.length === 0){ clearRoom(room); }
  });

  socket.on('setReady', (data) => {
    const room = data.room || socket.data.room;
    if (!room || !rooms[room]) return;
    const p = rooms[room].players.find(pl => pl.socketId === socket.id);
    if (p) { p.ready = !!data.ready; io.to(room).emit('roomUpdate', { players: rooms[room].players, roundTimer: rooms[room].timer }); }
  });

  socket.on('startMatch', (data) => {
    const room = data.room || socket.data.room;
    if (!room || !rooms[room]) return;
    if (rooms[room].players.length === 0) return;
    if (rooms[room].players[0].socketId !== socket.id) {
      // only host allowed normally
    }
    if (data.timer) rooms[room].timer = data.timer;
    startRoom(room, rooms[room].timer);
  });

  socket.on('updatePos', (data) => {
    const room = data.room || socket.data.room;
    if (!room || !rooms[room]) return;
    const p = rooms[room].players.find(pl => pl.socketId === socket.id);
    if (!p) return;
    p.x = data.x; p.y = data.y;
    io.to(room).emit('state', { players: rooms[room].players, roundTimer: rooms[room].timer });
  });

  socket.on('tagAttempt', (data) => {
    const room = data.room || socket.data.room;
    if (!room || !rooms[room]) return;
    const from = rooms[room].players.find(pl => pl.socketId === socket.id);
    const to = rooms[room].players.find(pl => pl.id === data.to || pl.socketId === data.to);
    if (!from || !to) return;
    if (from.tag && !to.tag){
      from.tag = false; to.tag = true;
      io.to(room).emit('state', { players: rooms[room].players, roundTimer: rooms[room].timer });
    }
  });

  socket.on('kickPlayer', (data) => {
    const room = data.room || socket.data.room;
    if (!room || !rooms[room]) return;
    if (rooms[room].players.length && rooms[room].players[0].socketId !== socket.id) return;
    rooms[room].players = rooms[room].players.filter(pl => pl.socketId !== data.id);
    io.to(room).emit('roomUpdate', { players: rooms[room].players, roundTimer: rooms[room].timer });
  });

  socket.on('disconnect', ()=>{
    const qi = matchQueue.indexOf(socket.id); if (qi !== -1) matchQueue.splice(qi,1);
    const room = socket.data.room;
    if (room && rooms[room]){
      rooms[room].players = rooms[room].players.filter(pl => pl.socketId !== socket.id);
      io.to(room).emit('playerLeft', { msg: 'A player disconnected', players: rooms[room].players });
      if (rooms[room].players.length === 0) { clearRoom(room); }
    }
  });

  function startRoom(room, timer){
    if (!rooms[room]) return;
    if (rooms[room].running) return;
    rooms[room].running = true;
    rooms[room].timer = timer || rooms[room].timer || 30;
    if (!rooms[room].players.some(p=>p.tag) && rooms[room].players.length>0){
      const idx = Math.floor(Math.random()*rooms[room].players.length);
      rooms[room].players[idx].tag = true;
    }
    io.to(room).emit('matchStarting', { players: rooms[room].players, roundTimer: rooms[room].timer });
    rooms[room].tickInterval = setInterval(()=>{
      rooms[room].timer -= 1;
      if (rooms[room].timer <= 0){
        rooms[room].players.forEach(p => { if (!p.tag) p.score = (p.score||0) + 1; });
        rooms[room].players.forEach((p, i)=>{
          const spawn = assignSpawnPos(i);
          p.x = spawn.x; p.y = spawn.y; p.tag = false;
        });
        if (rooms[room].players.length>0){
          const idx = Math.floor(Math.random()*rooms[room].players.length);
          rooms[room].players[idx].tag = true;
        }
        rooms[room].timer = timer;
      }
      io.to(room).emit('state', { players: rooms[room].players, roundTimer: rooms[room].timer });
    }, 1000);
  }

  function clearRoom(room){
    if (!rooms[room]) return;
    if (rooms[room].tickInterval) clearInterval(rooms[room].tickInterval);
    delete rooms[room];
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, ()=> console.log('Server listening on', PORT));
