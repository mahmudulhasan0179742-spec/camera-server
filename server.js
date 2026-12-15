const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));

const rooms = {};

wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    const room = url.searchParams.get('room');

    if (role === 'phone') {
        rooms[room] = ws;
        console.log(`Phone joined room ${room}`);
        ws.on('close', () => { delete rooms[room]; });
    } else if (role === 'pc') {
        ws.on('message', (msg) => {
            if (rooms[room]) rooms[room].send(msg.toString());
        });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server on ${PORT}`));
