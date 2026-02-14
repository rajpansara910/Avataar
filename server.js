const express = require("express");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();

const app = express();

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Database setup
const db = new sqlite3.Database("avataar_data.db");

// Initialize database tables
db.serialize(() => {
    db.run("CREATE TABLE IF NOT EXISTS parties (name TEXT UNIQUE)");
    db.run(`CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, 
        date TEXT, 
        party TEXT, 
        item TEXT, 
        pcs REAL, 
        cts REAL, 
        rp REAL, 
        rc REAL, 
        type TEXT, 
        amount REAL, 
        dp REAL, 
        dc REAL
    )`);
});

const PORT = process.env.PORT || 3000;

// ============== PARTY ENDPOINTS ==============

// Get all parties
app.get("/api/parties", (req, res) => {
    db.all("SELECT name FROM parties ORDER BY name ASC", (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Add new party
app.post("/api/parties", (req, res) => {
    const { name } = req.body;
    
    if (!name || !name.trim()) {
        return res.status(400).json({ error: "Party name is required" });
    }

    db.run("INSERT INTO parties (name) VALUES (?)", [name.trim()], function(err) {
        if (err) {
            return res.status(409).json({ error: "Party already exists" });
        }
        res.json({ success: true, name: name.trim() });
    });
});

// ============== ENTRY ENDPOINTS ==============

// Get all entries for a party
app.get("/api/entries/:party", (req, res) => {
    const party = req.params.party;
    
    db.all("SELECT * FROM entries WHERE party = ? ORDER BY id DESC", [party], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Get single entry by ID
app.get("/api/entries/detail/:id", (req, res) => {
    const id = req.params.id;
    
    db.get("SELECT * FROM entries WHERE id = ?", [id], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: "Entry not found" });
        res.json(row);
    });
});

// Create new entry (Issue, Receive, or Payment)
app.post("/api/entries", (req, res) => {
    const { date, party, item, pcs, cts, rp, rc, type, amount, dp, dc } = req.body;
    
    if (!party || !type) {
        return res.status(400).json({ error: "Party and type are required" });
    }

    db.run(
        `INSERT INTO entries (date, party, item, pcs, cts, rp, rc, type, amount, dp, dc) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            date || new Date().toISOString().split('T')[0], 
            party, 
            item || "", 
            pcs || 0, 
            cts || 0, 
            rp || 0, 
            rc || 0, 
            type, 
            amount || 0, 
            dp || 0, 
            dc || 0
        ],
        function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ success: true, id: this.lastID });
        }
    );
});

// Delete entry
app.delete("/api/entries/:id", (req, res) => {
    const id = req.params.id;
    
    db.run("DELETE FROM entries WHERE id = ?", [id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        if (this.changes === 0) {
            return res.status(404).json({ error: "Entry not found" });
        }
        res.json({ success: true, deleted: id });
    });
});

// ============== PENDING STOCK ENDPOINT ==============

// Get pending stock for a party
app.get("/api/pending/:party", (req, res) => {
    const party = req.params.party;
    
    db.all("SELECT * FROM entries WHERE party = ?", [party], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        
        let stockMap = {};
        
        // First, add all ISSUE entries
        rows.forEach(r => {
            if (r.type === 'ISSUE') {
                stockMap[r.id] = { 
                    id: r.id,
                    item: r.item, 
                    pcs: r.pcs, 
                    cts: r.cts, 
                    date: r.date 
                };
            }
        });
        
        // Then, subtract all REC entries
        rows.forEach(r => {
            if (r.type === 'REC' && r.amount && stockMap[r.amount]) {
                stockMap[r.amount].pcs -= (r.pcs + r.dp);
                stockMap[r.amount].cts -= (r.cts + r.dc);
            }
        });
        
        // Filter out items with negligible quantities
        let pendingItems = [];
        for (let id in stockMap) {
            let s = stockMap[id];
            if (s.pcs > 0.1 || s.cts > 0.01) {
                pendingItems.push(s);
            }
        }
        
        res.json(pendingItems);
    });
});

// ============== REPORT ENDPOINTS ==============

// Get monthly report for a party
app.get("/api/report/:party/:year/:month", (req, res) => {
    const { party, year, month } = req.params;
    const monthPadded = month.padStart(2, '0');
    
    db.all("SELECT * FROM entries WHERE party = ?", [party], (err, allRows) => {
        if (err) return res.status(500).json({ error: err.message });
        
        let earn = 0, paid = 0;
        let mIP = 0, mIC = 0, mRP = 0, mRC = 0, mDP = 0, mDC = 0;
        let rates = {};
        
        // Build rates map from ISSUE entries
        allRows.forEach(r => {
            if (r.type === 'ISSUE') {
                rates[r.id] = { rp: r.rp, rc: r.rc };
            }
        });
        
        // Calculate monthly stats
        allRows.forEach(r => {
            if (r.type === 'ISSUE' && r.date.startsWith(`${year}-${monthPadded}`)) {
                mIP += r.pcs;
                mIC += r.cts;
            }
            if (r.type === 'REC' && r.date.startsWith(`${year}-${monthPadded}`)) {
                let rPrice = rates[r.amount] || { rp: 0, rc: 0 };
                earn += (r.pcs * rPrice.rp) + (r.cts * rPrice.rc);
                mRP += r.pcs;
                mRC += r.cts;
                mDP += r.dp;
                mDC += r.dc;
            }
            if (r.type === 'PAY' && r.date.startsWith(`${year}-${monthPadded}`)) {
                paid += r.amount;
            }
        });
        
        res.json({
            earned: Math.round(earn),
            paid: Math.round(paid),
            balance: Math.round(earn - paid),
            monthlyIssue: { pcs: mIP, cts: parseFloat(mIC.toFixed(2)) },
            monthlyReceive: { pcs: mRP, cts: parseFloat(mRC.toFixed(2)) },
            monthlyDamage: { pcs: mDP, cts: parseFloat(mDC.toFixed(2)) }
        });
    });
});

// Get detailed earnings for a party in a specific month
app.get("/api/earnings-detail/:party/:year/:month", (req, res) => {
    const { party, year, month } = req.params;
    const monthPadded = month.padStart(2, '0');
    
    db.all("SELECT * FROM entries WHERE party = ?", [party], (err, allRows) => {
        if (err) return res.status(500).json({ error: err.message });
        
        let rates = {};
        allRows.forEach(r => {
            if (r.type === 'ISSUE') {
                rates[r.id] = { rp: r.rp, rc: r.rc, item: r.item };
            }
        });
        
        let details = [];
        let totalEarned = 0;
        
        allRows.forEach(r => {
            if (r.type === 'REC' && r.date.startsWith(`${year}-${monthPadded}`)) {
                let rPrice = rates[r.amount] || { rp: 0, rc: 0, item: "Unknown" };
                let lineAmt = (r.pcs * rPrice.rp) + (r.cts * rPrice.rc);
                totalEarned += lineAmt;
                
                details.push({
                    date: r.date,
                    issueId: r.amount,
                    item: rPrice.item,
                    pcs: r.pcs,
                    cts: r.cts,
                    ratePcs: rPrice.rp,
                    rateCts: rPrice.rc,
                    amount: Math.round(lineAmt)
                });
            }
        });
        
        res.json({
            details,
            totalEarned: Math.round(totalEarned)
        });
    });
});

// ============== SERVER START ==============

app.listen(PORT, () => {
    console.log(`✓ Server running on http://localhost:${PORT}`);
    console.log(`✓ Database: avataar_data.db`);
});

// Graceful shutdown
process.on('SIGINT', () => {
    db.close((err) => {
        if (err) console.error(err.message);
        console.log('\n✓ Database connection closed');
        process.exit(0);
    });
});