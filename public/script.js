const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(process.cwd(), 'avataar_data.db');
const db = new sqlite3.Database(dbPath);

let originalRecPcs = 0;
let originalRecCts = 0;

db.serialize(() => {
    db.run("CREATE TABLE IF NOT EXISTS parties (name TEXT UNIQUE)");
    db.run(`CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, party TEXT, item TEXT, 
        pcs REAL, cts REAL, rp REAL, rc REAL, type TEXT, amount REAL, dp REAL, dc REAL
    )`);
});

window.onload = () => {
    const today = new Date().toISOString().split('T')[0];
    if(document.getElementById("iDate")) document.getElementById("iDate").value = today;
    if(document.getElementById("rDate")) document.getElementById("rDate").value = today;
    
    const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    const mSelect = document.getElementById("fMonth");
    if(mSelect) {
        mSelect.innerHTML = months.map((m, i) => `<option value="${i}">${m}</option>`).join('');
        mSelect.value = new Date().getMonth();
    }

    const ySelect = document.getElementById("fYear");
    if (ySelect) {
        const currY = new Date().getFullYear();
        for(let y = currY; y >= currY - 2; y--) ySelect.options.add(new Option(y, y));
        ySelect.value = currY;
    }
    loadPartyList();
};

function loadPartyList() {
    db.all("SELECT name FROM parties ORDER BY name ASC", (err, rows) => {
        if (err) return;
        let html = '<option value="">-- Select Party --</option>';
        rows.forEach(r => html += `<option value="${r.name}">${r.name}</option>`);
        document.getElementById("pName").innerHTML = html;
    });
}

function addNewParty() {
    const name = document.getElementById("newParty").value.trim();
    if (!name) return alert("નામ લખો!");
    db.run("INSERT INTO parties (name) VALUES (?)", [name], (err) => {
        if (err) return alert("પાર્ટી પહેલેથી જ છે!");
        document.getElementById("newParty").value = "";
        loadPartyList();
    });
}

function fillPendingDetails(val) {
    if(!val) {
        originalRecPcs = 0; originalRecCts = 0;
        document.getElementById("rPcs").value = "";
        document.getElementById("rCts").value = "";
        return;
    }
    const data = JSON.parse(val);
    originalRecPcs = data.pcs;
    originalRecCts = data.cts;
    document.getElementById("rPcs").value = data.pcs;
    document.getElementById("rCts").value = data.cts.toFixed(2);
    document.getElementById("dPcs").value = "";
    document.getElementById("dCts").value = "";
}

function calcNetRec() {
    let dp = parseFloat(document.getElementById("dPcs").value) || 0;
    let dc = parseFloat(document.getElementById("dCts").value) || 0;
    document.getElementById("rPcs").value = Math.max(0, originalRecPcs - dp);
    document.getElementById("rCts").value = Math.max(0, originalRecCts - dc).toFixed(2);
}

function updatePendingDropdown(partyName) {
    db.all("SELECT * FROM entries WHERE party = ?", [partyName], (err, rows) => {
        if (err) return;
        let stockMap = {}; 
        rows.forEach(r => {
            if(r.type === 'ISSUE') stockMap[r.id] = { item: r.item, pcs: r.pcs, cts: r.cts, date: r.date };
        });
        rows.forEach(r => {
            if(r.type === 'REC' && r.amount && stockMap[r.amount]) {
                stockMap[r.amount].pcs -= (r.pcs + r.dp);
                stockMap[r.amount].cts -= (r.cts + r.dc);
            }
        });
        let dropdown = document.getElementById("rItemSelect");
        dropdown.innerHTML = '<option value="">-- Select Pending Item --</option>';
        let totalPendingPcs = 0;
        let totalPendingCts = 0;
        for(let id in stockMap) {
            let s = stockMap[id];
            if(s.pcs > 0.1 || s.cts > 0.01) {
                totalPendingPcs += s.pcs;
                totalPendingCts += s.cts;
                let label = `ID:${id} | ${s.item} | P:${s.pcs.toFixed(0)} | C:${s.cts.toFixed(2)}`;
                let val = JSON.stringify({id: id, item: s.item, pcs: s.pcs, cts: s.cts});
                dropdown.options.add(new Option(label, val));
            }
        }
        document.getElementById("stPcs").innerText = Math.round(totalPendingPcs);
        document.getElementById("stCts").innerText = totalPendingCts.toFixed(2);
    });
}

function saveData(type) {
    const party = document.getElementById("pName").value;
    if(!party) return alert("પાર્ટી પસંદ કરો!");
    let date = (type === 'REC') ? document.getElementById("rDate").value : document.getElementById("iDate").value;
    let item="", pcs=0, cts=0, rp=0, rc=0, amt=0, dp=0, dc=0;
    if(type === 'ISSUE') {
        item = document.getElementById("iItem").value || "Work";
        pcs = parseFloat(document.getElementById("iPcs").value) || 0;
        cts = parseFloat(document.getElementById("iCts").value) || 0;
        rp = parseFloat(document.getElementById("ratePcs").value) || 0;
        rc = parseFloat(document.getElementById("rateCts").value) || 0;
    } else if (type === 'REC') {
        const selVal = document.getElementById("rItemSelect").value;
        if(!selVal) return alert("ચલણ પસંદ કરો!");
        const selData = JSON.parse(selVal);
        item = selData.item;
        amt = selData.id; 
        pcs = parseFloat(document.getElementById("rPcs").value) || 0;
        cts = parseFloat(document.getElementById("rCts").value) || 0;
        dp = parseFloat(document.getElementById("dPcs").value) || 0;
        dc = parseFloat(document.getElementById("dCts").value) || 0;
    } else if (type === 'PAY') {
        amt = parseFloat(document.getElementById("payAmt").value) || 0;
        item = "Cash Payment";
    }
    db.run(`INSERT INTO entries (date, party, item, pcs, cts, rp, rc, type, amount, dp, dc) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [date, party, item, pcs, cts, rp, rc, type, amt, dp, dc], function(err) {
        if (err) return alert(err.message);
        clearInputs();
        loadAll(party);
    });
}

function loadAll(name) {
    if(!name) return resetDisplays();
    updatePendingDropdown(name);
    db.all("SELECT * FROM entries WHERE party = ? ORDER BY id DESC", [name], (err, rows) => {
        if (err) return;
        let hI = "", hR = "";
        rows.forEach(r => {
            if(r.type === 'ISSUE') {
                hI += `<tr><td>${r.date}</td><td>[${r.id}] ${r.item}</td><td>${r.pcs}/${r.cts}</td>
                       <td class="action-btns"><button class="print-btn" onclick="printChallan(${r.id})"><i class="fas fa-print"></i></button>
                       <button class="del-btn" onclick="del(${r.id})"><i class="fas fa-trash"></i></button></td></tr>`;
            } else if(r.type === 'REC') {
                hR += `<tr><td>${r.date}</td><td>ID: ${r.amount}</td><td>${r.pcs}/<b style="color:red">${r.dp}</b></td><td>${r.cts}/<b style="color:red">${r.dc}</b></td>
                       <td><button class="del-btn" onclick="del(${r.id})"><i class="fas fa-trash"></i></button></td></tr>`;
            }
        });
        document.getElementById("bodyI").innerHTML = hI;
        document.getElementById("bodyR").innerHTML = hR;
        loadReport();
    });
}

function loadReport() {
    const name = document.getElementById("pName").value;
    const year = document.getElementById("fYear").value;
    const month = (parseInt(document.getElementById("fMonth").value) + 1).toString().padStart(2, '0');

    db.all(`SELECT * FROM entries WHERE party = ?`, [name], (err, allRows) => {
        let earn = 0, paid = 0, mIP=0, mIC=0, mRP=0, mRC=0, mDP=0, mDC=0;
        let rates = {};
        allRows.forEach(r => { if(r.type === 'ISSUE') rates[r.id] = {rp: r.rp, rc: r.rc}; });

        allRows.forEach(r => {
            if(r.type === 'ISSUE' && r.date.startsWith(year + "-" + month)) {
                mIP += r.pcs; mIC += r.cts;
            }
            if(r.type === 'REC' && r.date.startsWith(year + "-" + month)) {
                let rPrice = rates[r.amount] || {rp:0, rc:0};
                earn += (r.pcs * rPrice.rp) + (r.cts * rPrice.rc);
                mRP += r.pcs; mRC += r.cts; mDP += r.dp; mDC += r.dc;
            }
            if(r.type === 'PAY' && r.date.startsWith(year + "-" + month)) paid += r.amount;
        });

        document.getElementById("rEarn").innerText = "₹" + Math.round(earn).toLocaleString();
        document.getElementById("rPaid").innerText = "₹" + Math.round(paid).toLocaleString();
        document.getElementById("rBal").innerText = "₹" + Math.round(earn - paid).toLocaleString();
        document.getElementById("mIssuePcs").innerText = mIP;
        document.getElementById("mIssueCts").innerText = mIC.toFixed(2);
        document.getElementById("mRecPcs").innerText = mRP;
        document.getElementById("mRecCts").innerText = mRC.toFixed(2);
        document.getElementById("mDmgPcs").innerHTML = `<b style="color:red">${mDP}</b>`;
        document.getElementById("mDmgCts").innerHTML = `<b style="color:red">${mDC.toFixed(2)}</b>`;
    });
}

function showEarningsDetail() {
    const name = document.getElementById("pName").value;
    if(!name) return;
    const year = document.getElementById("fYear").value;
    const month = (parseInt(document.getElementById("fMonth").value) + 1).toString().padStart(2, '0');

    db.all(`SELECT * FROM entries WHERE party = ?`, [name], (err, allRows) => {
        let rates = {};
        allRows.forEach(r => { if(r.type === 'ISSUE') rates[r.id] = {rp: r.rp, rc: r.rc, item: r.item}; });

        let detailMsg = `Detailed Earnings for ${name} (${month}/${year}):\n\n`;
        let count = 0;
        let totalEarned = 0;

        allRows.forEach(r => {
            if(r.type === 'REC' && r.date.startsWith(year + "-" + month)) {
                let rPrice = rates[r.amount] || {rp:0, rc:0, item: "Unknown"};
                let lineAmt = (r.pcs * rPrice.rp) + (r.cts * rPrice.rc);
                totalEarned += lineAmt;
                count++;
                detailMsg += `${count}. ${r.date} | ID:${r.amount} | ${rPrice.item}\n`;
                detailMsg += `   Pcs:${r.pcs} x ₹${rPrice.rp} + Cts:${r.cts} x ₹${rPrice.rc} = ₹${Math.round(lineAmt)}\n\n`;
            }
        });

        if(count === 0) alert("આ મહિનામાં કોઈ Receive એન્ટ્રી નથી.");
        else {
            detailMsg += `----------------------------\nTOTAL EARNED: ₹${Math.round(totalEarned)}`;
            alert(detailMsg);
        }
    });
}

function showPendingPopup() {
    const name = document.getElementById("pName").value;
    if(!name) return;
    let select = document.getElementById("rItemSelect");
    let msg = `Pending Stock for ${name}:\n\n`;
    for (let i = 1; i < select.options.length; i++) {
        msg += select.options[i].text + "\n";
    }
    alert(msg === `Pending Stock for ${name}:\n\n` ? "No Pending Stock" : msg);
}

// UPDATE: PRINT CHALLAN WITH "AVATAAR DIAMOND" HEADING
function printChallan(id) {
    db.get("SELECT * FROM entries WHERE id = ?", [id], (err, r) => {
        const win = window.open('', '', 'height=600,width=800');
        win.document.write(`
        <html>
        <head>
            <style>
                body { font-family: 'Segoe UI', sans-serif; padding: 20px; color: #333; }
                .bill-box { border: 2px solid #000; padding: 20px; position: relative; }
                .header-main { text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 20px; }
                .header-main h1 { margin: 0; font-size: 28px; text-transform: uppercase; letter-spacing: 2px; }
                .contact-info { font-size: 14px; margin-top: 5px; font-weight: bold; }
                .address-info { font-size: 14px; margin-top: 3px; }
                .info-row { display: flex; justify-content: space-between; margin: 15px 0; font-size: 18px; border-bottom: 1px dashed #ccc; padding-bottom: 5px; }
                .item-table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                .item-table th, .item-table td { border: 1px solid #000; padding: 12px; text-align: left; font-size: 18px; }
                .footer { margin-top: 80px; display: flex; justify-content: space-between; font-weight: bold; }
                .sign-box { border-top: 1px solid #000; width: 200px; text-align: center; padding-top: 5px; }
            </style>
        </head>
        <body>
            <div class="bill-box">
                <div class="header-main">
                    <h1>AVATAAR DIAMOND</h1>
                    <div class="contact-info">Mo. 9879677217</div>
                    <div class="address-info">22,23 SAVANI DIAMOND SOC, SAVANI MINIBAJAR</div>
                </div>
                
                <div class="info-row">
                    <span><b>Challan No:</b> ${r.id}</span>
                    <span><b>Date:</b> ${r.date}</span>
                </div>
                
                <div class="info-row">
                    <span><b>Party Name:</b> ${r.party}</span>
                </div>

                <table class="item-table">
                    <thead>
                        <tr>
                            <th>Item / Kapan Description</th>
                            <th>Pcs</th>
                            <th>Carats (Cts)</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>${r.item}</td>
                            <td>${r.pcs}</td>
                            <td>${r.cts.toFixed(2)}</td>
                        </tr>
                    </tbody>
                </table>

                <div class="footer">
                    <div class="sign-box">Receiver's Signature</div>
                    <div class="sign-box">For, AVATAAR DIAMOND</div>
                </div>
            </div>
        </body>
        </html>
        `);
        win.document.close();
        setTimeout(() => { win.print(); win.close(); }, 500);
    });
}

function clearInputs() {
    ["iItem","iPcs","iCts","ratePcs","rateCts","rPcs","rCts","dPcs","dCts","payAmt"].forEach(id => {
        if(document.getElementById(id)) document.getElementById(id).value = "";
    });
    document.getElementById("rItemSelect").value = "";
}

function resetDisplays() {
    ["stPcs","stCts","rEarn","rPaid","rBal","mIssuePcs","mIssueCts","mRecPcs","mRecCts","mDmgPcs","mDmgCts"].forEach(id => {
        if(document.getElementById(id)) document.getElementById(id).innerText = id.includes("Cts") ? "0.00" : "0";
    });
    document.getElementById("bodyI").innerHTML = "";
    document.getElementById("bodyR").innerHTML = "";
}

function tab(t) {
    document.getElementById("boxIssue").style.display = t === 'issue' ? 'block' : 'none';
    document.getElementById("boxReceive").style.display = t === 'receive' ? 'block' : 'none';
    document.getElementById("ti").classList.toggle("active", t === 'issue');
    document.getElementById("tr").classList.toggle("active", t === 'receive');
}

function del(id) {
    if(confirm("Delete this entry?")) db.run("DELETE FROM entries WHERE id = ?", [id], () => loadAll(document.getElementById("pName").value));
}