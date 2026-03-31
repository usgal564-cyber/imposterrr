const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Static файлуудыг public хавтасаас сервэрлэх
app.use(express.static(path.join(__dirname, 'public')));

// Бүх room-уудыг хадгалах объект
const rooms = {};

// Сэдвүүдийн сан - ангилал бүрт Монгол хэлээр
const topics = {
  "Спорт": ["Футбол", "Сагсан бөмбөг", "Бокс", "Үндэсний бөх", "Жүдо", "Тэндэрдэгч", "Шагай харваа", "Карате"],
  "Хоол хүнс": ["Бууз", "Хуушуур", "Цуйван", "Банш", "Шөл", "Тахианы шөл", "Гоймон", "Цэцэг"],
  "Амралт": ["Гадаад аялал", "Уулын аялал", "Далайн эрэг", "Ойн зугаалга", "Тэрмийн аялал", "Спорт цогцолбор", "Байгалийн цэцэрлэг"],
  "Шинжлэх ухаан": ["Сансар огторгуй", "Динозавр", "Химийн урвал", "Цахилгаан сүлдэн", "Атомын бүтэц", "Нано технологи", "Давтамж"],
  "Урлаг": ["Уран зураг", "Дуу хоолой", "Бүжгийн урлаг", "Кино урлаг", "Театр", "Хөгжим", "Уран баримал"],
  "Технологи": ["Хиймэл оюун ухаан", "Робот техник", "Виртуал бодит байдал", "Дрон", "Гар утас", "Квант компьютер", "Блокчейн"],
  "Амьтад": ["Ирвэс", "Баавгай", "Шилүүс", "Арслан", "Гахай", "Таар", "Адуу", "Үхэр"],
  "Кино": ["Марвел кино", "Аниме", "Хоррор кино", "Инээдмийн кино", "БJapanese кино", "Намар урлаг", "Гэр бүлийн кино"]
};

// Санамсаргүй room код үүсгэх
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

// Ангилалаас санамсаргүй сэдэв сонгох
function getRandomTopic(category) {
  const list = topics[category] || topics["Спорт"];
  return list[Math.floor(Math.random() * list.length)];
}

// Room-ын одоогийн төлвийг буцаах
function getRoomState(room) {
  return {
    players: room.players.map(p => ({ id: p.id, name: p.name })),
    phase: room.phase,
    host: room.host,
    round: room.round,
    playerCount: room.players.length
  };
}

// Тоглогчийн өнгөөс авах
const playerColors = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#ec4899'];

io.on('connection', (socket) => {
  console.log('Холбогдсон:', socket.id);

  // === ROOM ҮҮСГЭХ ===
  socket.on('createRoom', ({ playerName }) => {
    if (!playerName || playerName.trim().length < 1) {
      socket.emit('roomError', 'Нэрээ оруулна уу');
      return;
    }
    const roomCode = generateRoomCode();
    rooms[roomCode] = {
      host: socket.id,
      players: [{ id: socket.id, name: playerName.trim(), role: null, voted: false, votedFor: null }],
      phase: 'waiting',
      impostor: null,
      topic: null,
      topicCategory: null,
      round: 0,
      impostorFound: false
    };
    socket.join(roomCode);
    socket.emit('roomCreated', { roomCode, ...getRoomState(rooms[roomCode]), isHost: true });
  });

  // === ROOM-Д ОРОХ ===
  socket.on('joinRoom', ({ roomCode, playerName }) => {
    const code = roomCode.toUpperCase().trim();
    const room = rooms[code];
    if (!playerName || playerName.trim().length < 1) {
      socket.emit('roomError', 'Нэрээ оруулна уу');
      return;
    }
    if (!room) {
      socket.emit('roomError', 'Тийм кодтой room олдсонгүй');
      return;
    }
    if (room.phase !== 'waiting') {
      socket.emit('roomError', 'Тоглоом аль хэдийн эхэлсэн байна');
      return;
    }
    if (room.players.length >= 5) {
      socket.emit('roomError', 'Room дүүрсэн (хамгийн ихдээ 5 хүн)');
      return;
    }
    if (room.players.some(p => p.name === playerName.trim())) {
      socket.emit('roomError', 'Ийм нэртэй хүн байна');
      return;
    }

    room.players.push({ id: socket.id, name: playerName.trim(), role: null, voted: false, votedFor: null });
    socket.join(code);
    socket.emit('roomJoined', { roomCode: code, ...getRoomState(room), isHost: false });
    io.to(code).emit('playerUpdate', getRoomState(room));
  });

  // === ТОГЛООМ ЭХЛҮҮЛЭХ ===
  socket.on('startGame', ({ roomCode, category }) => {
    const room = rooms[roomCode];
    if (!room || room.host !== socket.id) return;
    if (room.players.length < 3) {
      socket.emit('roomError', 'Хамгийн багадаа 3 хүн шаардлагатай');
      return;
    }

    const topic = getRandomTopic(category);
    const impostorIdx = Math.floor(Math.random() * room.players.length);

    room.players.forEach((p, i) => {
      p.role = i === impostorIdx ? 'impostor' : 'citizen';
      p.voted = false;
      p.votedFor = null;
    });
    room.impostor = room.players[impostorIdx].id;
    room.topic = topic;
    room.topicCategory = category;
    room.phase = 'roleReveal';
    room.round = 1;
    room.impostorFound = false;

    // Тоглогч бүрт role-оо мэдэгдэх
    room.players.forEach(p => {
      io.to(p.id).emit('gameStarted', {
        role: p.role,
        topic: p.role === 'citizen' ? topic : null,
        category,
        playerCount: room.players.length,
        players: room.players.map((pl, idx) => ({
          id: pl.id, name: pl.name, color: playerColors[idx]
        }))
      });
    });
  });

  // === ЯРИЛЦЛАГА ЭХЛҮҮЛЭХ ===
  socket.on('startDiscussion', ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.host !== socket.id) return;
    room.phase = 'discussion';
    io.to(roomCode).emit('discussionStarted', {
      topic: room.topic,
      category: room.topicCategory,
      round: room.round
    });
  });

  // === ЧАТ МЕССЕЖ ===
  socket.on('chatMessage', ({ roomCode, message }) => {
    const room = rooms[roomCode];
    if (!room || room.phase !== 'discussion') return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;

    // HTML tag-уудыг арилгах, урт хязгаарлах
    const filtered = message.replace(/<[^>]*>/g, '').substring(0, 200);
    if (!filtered.trim()) return;

    const playerIdx = room.players.findIndex(p => p.id === socket.id);

    io.to(roomCode).emit('chatMessage', {
      sender: player.name,
      senderId: socket.id,
      message: filtered,
      color: playerColors[playerIdx] || '#94a3b8',
      time: new Date().toLocaleTimeString('mn-MN', { hour: '2-digit', minute: '2-digit' })
    });
  });

  // === САНАЛ ХУРААЛТ ЭХЛҮҮЛЭХ ===
  socket.on('startVoting', ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.host !== socket.id) return;
    room.phase = 'voting';
    room.players.forEach(p => { p.voted = false; p.votedFor = null; });
    io.to(roomCode).emit('votingStarted', {
      players: room.players.map((p, idx) => ({ id: p.id, name: p.name, color: playerColors[idx] }))
    });
  });

  // === САНАЛ ӨГӨХ ===
  socket.on('castVote', ({ roomCode, targetId }) => {
    const room = rooms[roomCode];
    if (!room || room.phase !== 'voting') return;

    const voter = room.players.find(p => p.id === socket.id);
    if (!voter || voter.voted) return;
    // Өөрөөсөө санал өгч болохгүй
    if (targetId !== 'skip' && targetId === socket.id) return;

    voter.voted = true;
    voter.votedFor = targetId;

    // Санал өгсөн хүмүүсийн мэдээлэл
    io.to(roomCode).emit('voteUpdate', {
      votedCount: room.players.filter(p => p.voted).length,
      totalPlayers: room.players.length
    });

    // Бүх хүн санал өгсөн үү
    if (room.players.every(p => p.voted)) {
      processVotes(roomCode);
    }
  });

  // Саналыг боловсруулах функц
  function processVotes(roomCode) {
    const room = rooms[roomCode];
    if (!room) return;

    const voteCount = {};
    room.players.forEach(p => {
      if (p.votedFor) {
        voteCount[p.votedFor] = (voteCount[p.votedFor] || 0) + 1;
      }
    });

    let maxVotes = 0;
    let eliminatedId = null;
    let tie = false;

    for (const [id, count] of Object.entries(voteCount)) {
      if (count > maxVotes) {
        maxVotes = count;
        eliminatedId = id;
        tie = false;
      } else if (count === maxVotes) {
        tie = true;
      }
    }

    // "skip" хамгийн их санал авсан бол хасахгүй
    if (eliminatedId === 'skip') {
      eliminatedId = null;
    }

    const isImpostor = !tie && eliminatedId === room.impostor;
    const eliminatedPlayer = (!tie && eliminatedId) ? room.players.find(p => p.id === eliminatedId) : null;

    if (isImpostor) room.impostorFound = true;
    room.phase = 'result';

    // Саналын дүнг бэлтгэх
    const voteResults = Object.entries(voteCount)
      .map(([id, count]) => {
        if (id === 'skip') return { name: 'Алгасах', count, isSkip: true };
        const p = room.players.find(pl => pl.id === id);
        const idx = room.players.findIndex(pl => pl.id === id);
        return { name: p ? p.name : '?', count, color: playerColors[idx], isSkip: false };
      })
      .sort((a, b) => b.count - a.count);

    io.to(roomCode).emit('voteResult', {
      eliminated: eliminatedPlayer ? { name: eliminatedPlayer.name } : null,
      isImpostor,
      tie,
      voteResults,
      impostorName: room.players.find(p => p.id === room.impostor)?.name,
      impostorFound: room.impostorFound
    });
  }

  // === ШИНЭ ҮЕ (Халдагч олдоогүй бол) ===
  socket.on('newRound', ({ roomCode, category }) => {
    const room = rooms[roomCode];
    if (!room || room.host !== socket.id) return;
    if (room.impostorFound) return;

    const topic = getRandomTopic(category);
    room.topic = topic;
    room.topicCategory = category;
    room.phase = 'discussion';
    room.round++;
    room.players.forEach(p => { p.voted = false; p.votedFor = null; });

    room.players.forEach(p => {
      io.to(p.id).emit('roundStarted', {
        round: room.round,
        topic: p.role === 'citizen' ? topic : null,
        category,
        role: p.role
      });
    });
  });

  // === ТОГЛООМ ДУУСГАХ ===
  socket.on('endGame', ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.host !== socket.id) return;

    const impostorName = room.players.find(p => p.id === room.impostor)?.name;
    io.to(roomCode).emit('gameEnded', {
      impostorName,
      impostorFound: room.impostorFound,
      rounds: room.round
    });

    // Room-ыг waiting төлөвт буцаах
    room.phase = 'waiting';
    room.players.forEach(p => { p.role = null; p.voted = false; p.votedFor = null; });
    room.impostor = null;
    room.topic = null;
    room.round = 0;
    room.impostorFound = false;
    io.to(roomCode).emit('playerUpdate', getRoomState(room));
  });

  // === ХОЛБОГДОЛ ДУУСАХ ===
  socket.on('disconnect', () => {
    for (const [code, room] of Object.entries(rooms)) {
      const idx = room.players.findIndex(p => p.id === socket.id);
      if (idx !== -1) {
        room.players.splice(idx, 1);
        if (room.players.length === 0) {
          delete rooms[code];
        } else {
          // Хост гарвал шинэ хост томилох
          if (room.host === socket.id) {
            room.host = room.players[0].id;
            io.to(code).emit('hostChanged', { newHostName: room.players[0].name });
          }
          // Хэрэв идэвхтэй тоглоом байсан бол дуусгах
          if (room.phase !== 'waiting' && room.players.length < 3) {
            io.to(code).emit('gameEnded', {
              impostorName: room.players.find(p => p.id === room.impostor)?.name || '?',
              impostorFound: false,
              rounds: room.round,
              aborted: true
            });
            room.phase = 'waiting';
            room.players.forEach(p => { p.role = null; p.voted = false; p.votedFor = null; });
            room.impostor = null;
            room.topic = null;
            room.round = 0;
            room.impostorFound = false;
          }
          io.to(code).emit('playerUpdate', getRoomState(room));
        }
        break;
      }
    }
  });
});

// Порт тохируулах - Render.com environment variable ашиглах
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер ажиллаж байна: порт ${PORT}`);
});