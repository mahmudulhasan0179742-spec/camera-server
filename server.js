const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(express.json({ limit: '50mb' }));
app.use(express.raw({ type: 'application/octet-stream', limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const phones = {};
const pcClients = new Set();

wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    const room = url.searchParams.get('room');

    if (role === 'phone') {
        if (phones[room] && phones[room].ws) {
            try { phones[room].ws.terminate(); } catch (e) {}
        }
        phones[room] = { ws: ws, lastPing: Date.now() };
        console.log(`Phone joined room ${room}`);
        broadcastPhoneList();

        ws.on('message', (msg) => {
            const text = msg.toString();
            if (text === 'PING') {
                if (phones[room]) phones[room].lastPing = Date.now();
            } else if (text.startsWith('{')) {
                broadcastToPCs(text);
            }
        });

        ws.on('close', () => {
            if (phones[room] && phones[room].ws === ws) {
                delete phones[room];
                console.log(`Phone left room ${room}`);
                broadcastPhoneList();
            }
        });

        ws.on('error', () => {
            if (phones[room] && phones[room].ws === ws) {
                delete phones[room];
                broadcastPhoneList();
            }
        });
    } else if (role === 'pc') {
        pcClients.add(ws);
        sendPhoneList(ws);

        ws.on('message', (msg) => {
            try {
                const data = JSON.parse(msg.toString());
                if (data.cmd && data.room) {
                    const phone = phones[data.room];
                    if (phone && phone.ws.readyState === WebSocket.OPEN) {
                        phone.ws.send(data.cmd);
                    }
                }
            } catch (e) {}
        });

        ws.on('close', () => pcClients.delete(ws));
    }
});

setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const room in phones) {
        if (now - phones[room].lastPing > 30000) {
            console.log(`Phone ${room} timed out`);
            try { phones[room].ws.terminate(); } catch (e) {}
            delete phones[room];
            changed = true;
        }
    }
    if (changed) broadcastPhoneList();
}, 10000);

function sendPhoneList(ws) {
    const list = Object.keys(phones).map(room => ({ room: room, online: true }));
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'phone_list', phones: list }));
    }
}

function broadcastPhoneList() {
    const list = Object.keys(phones).map(room => ({ room: room, online: true }));
    const message = JSON.stringify({ type: 'phone_list', phones: list });
    pcClients.forEach(pc => {
        if (pc.readyState === WebSocket.OPEN) pc.send(message);
    });
}

function broadcastToPCs(message) {
    pcClients.forEach(pc => {
        if (pc.readyState === WebSocket.OPEN) pc.send(message);
    });
}

app.get('/health', (req, res) => {
    res.status(200).send('OK');
});

app.post('/upload/:filename', (req, res) => {
    try {
        const filePath = path.join(UPLOAD_DIR, req.params.filename);
        fs.writeFileSync(filePath, req.body);
        res.json({ ok: true, file: req.params.filename });
    } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

// Cache বন্ধ করে ফাইল লিস্ট পাঠানো
app.get('/files', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    try {
        const files = fs.readdirSync(UPLOAD_DIR).map(f => {
            const stats = fs.statSync(path.join(UPLOAD_DIR, f));
            return { name: f, size: stats.size, time: stats.mtime };
        });
        res.json(files);
    } catch (e) { res.json([]); }
});

// Preview-তে cache বন্ধ
app.get('/preview/:filename', (req, res) => {
    const filePath = path.join(UPLOAD_DIR, req.params.filename);
    if (!fs.existsSync(filePath)) return res.status(404).send('Not found');
    
    const ext = path.extname(req.params.filename).toLowerCase();
    const mimeTypes = {
        '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
        '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4',
        '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mp3': 'audio/mpeg',
        '.3gp': 'audio/3gpp', '.wav': 'audio/wav', '.m4a': 'audio/mp4'
    };
    
    const mime = mimeTypes[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(filePath);
});

app.get('/download/:filename', (req, res) => {
    const filePath = path.join(UPLOAD_DIR, req.params.filename);
    if (fs.existsSync(filePath)) res.download(filePath);
    else res.status(404).send('Not found');
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`Server on ${PORT}`));
