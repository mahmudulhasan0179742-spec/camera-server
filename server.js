const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

app.use(express.json({ limit: '50mb' }));
app.use(express.raw({ type: 'application/octet-stream', limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const phones = {};     // room -> phone ws (একাধিক ফোন)
const pcClients = {};  // room -> Set of pc ws

wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    const room = url.searchParams.get('room');

    if (role === 'phone') {
        phones[room] = ws;
        console.log(`Phone joined room ${room}`);
        broadcastToPCs('all', 'PHONES_UPDATE');
        
        ws.on('message', (msg) => {
            const text = msg.toString();
            if (text === 'PING') {
                // heartbeat
            }
        });

        ws.on('close', () => {
            delete phones[room];
            console.log(`Phone left room ${room}`);
            broadcastToPCs('all', 'PHONES_UPDATE');
        });
    } else if (role === 'pc') {
        // PC-তে সব ফোনের তালিকা
        pcClients['all'] = pcClients['all'] || new Set();
        pcClients['all'].add(ws);
        
        // সব ফোনের তালিকা পাঠাও
        sendPhoneList(ws);
        
        ws.on('message', (msg) => {
            const text = msg.toString();
            try {
                const data = JSON.parse(text);
                if (data.cmd && data.room) {
                    // নির্দিষ্ট ফোনে কমান্ড পাঠাও
                    if (phones[data.room]) {
                        phones[data.room].send(data.cmd);
                    }
                } else if (data.cmd === 'REFRESH') {
                    sendPhoneList(ws);
                }
            } catch (e) {
                // পুরনো ফরম্যাট
                if (phones['phone']) phones['phone'].send(text);
            }
        });

        ws.on('close', () => {
            if (pcClients['all']) pcClients['all'].delete(ws);
        });
    }
});

function sendPhoneList(ws) {
    const list = Object.keys(phones).map(room => ({
        room: room,
        online: true
    }));
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'phone_list', phones: list }));
    }
}

function broadcastToPCs(room, message) {
    if (pcClients['all']) {
        pcClients['all'].forEach(pc => {
            if (pc.readyState === WebSocket.OPEN) {
                if (message === 'PHONES_UPDATE') {
                    sendPhoneList(pc);
                } else {
                    pc.send(message);
                }
            }
        });
    }
}

app.post('/upload/:filename', (req, res) => {
    try {
        const filename = req.params.filename;
        const filePath = path.join(UPLOAD_DIR, filename);
        fs.writeFileSync(filePath, req.body);
        res.json({ ok: true, file: filename });
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
});

app.get('/files', (req, res) => {
    try {
        const files = fs.readdirSync(UPLOAD_DIR).map(f => {
            const stats = fs.statSync(path.join(UPLOAD_DIR, f));
            return { name: f, size: stats.size, time: stats.mtime };
        });
        res.json(files);
    } catch (e) {
        res.json([]);
    }
});

app.get('/download/:filename', (req, res) => {
    const filePath = path.join(UPLOAD_DIR, req.params.filename);
    if (fs.existsSync(filePath)) {
        res.download(filePath);
    } else {
        res.status(404).send('Not found');
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server on ${PORT}`));
