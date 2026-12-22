/* SIMS - app.js
   Main program of the inventory system: products, stock movements, suppliers,
   reports, low-stock alerts and reorder suggestions. Data is saved in the browser (localStorage).
   Needs auth.js to be loaded first (it tells us who is logged in). */
(function () {
  'use strict';

  var KEY = 'sims_data_v1';
  var DAY = 86400000;

  // Only logged-in users may open this page (the login is done in login.html / auth.js)
  var user = SIMS_AUTH.current();
  if (!user) { window.location.replace('login.html'); return; }
  var db = loadDb();
  var currentView = 'dashboard';
  var uiState = { q: '', cat: '', period: 'weekly', mType: '', mQ: '' };

  /* ---------- helpers ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rm(n) { return 'RM ' + Number(n || 0).toFixed(2); }
  function fmtDate(ts) {
    var d = new Date(ts);
    return d.toLocaleDateString('en-MY', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' +
      d.toLocaleTimeString('en-MY', { hour: '2-digit', minute: '2-digit' });
  }
  function uid(p) { return p + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }
  function startOfToday() { var d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function isOwner() { return user && user.role === 'owner'; }
  function saveDb() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* storage full or blocked */ }
  }
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function findProduct(id) {
    for (var i = 0; i < db.products.length; i++) if (db.products[i].id === id) return db.products[i];
    return null;
  }
  function findSupplier(id) {
    for (var i = 0; i < db.suppliers.length; i++) if (db.suppliers[i].id === id) return db.suppliers[i];
    return null;
  }
  function supplierName(id) { var s = findSupplier(id); return s ? s.name : '-'; }
  function statusOf(p) { return p.qty <= 0 ? 'out' : (p.qty <= p.reorder ? 'low' : 'ok'); }
  function statusBadge(p) {
    var s = statusOf(p);
    var label = s === 'out' ? 'Out of stock' : (s === 'low' ? 'Low stock' : 'In stock');
    return '<span class="badge ' + s + '">' + label + '</span>';
  }
  function typeBadge(t) {
    var cls = t === 'in' ? 'in' : (t === 'out' ? 'out' : 'adj');
    var label = t === 'in' ? 'Stock in' : (t === 'out' ? 'Stock out' : 'Adjustment');
    return '<span class="badge ' + cls + '">' + label + '</span>';
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(s)) s = "'" + s; // avoid spreadsheet formula injection
    return '"' + s.replace(/"/g, '""') + '"';
  }
  var lastCsv = '';
  function showCsv(title, rows) {
    lastCsv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    openDialog('<h3>' + esc(title) + '</h3><div class="note">Copy this text and paste it into Excel or Google Sheets, or save it as a .csv file.</div>' +
      '<textarea id="csvBox" readonly rows="10" style="margin-top:.6rem;font-family:monospace;font-size:.8rem">' + esc(lastCsv) + '</textarea>' +
      '<div class="note" id="csvMsg" role="status"></div>' +
      '<div class="dlg-actions"><button type="button" class="btn ghost" data-action="closeDlg">Close</button><button type="button" class="btn" data-action="copyCsv">Copy</button></div>');
  }

  /* ---------- data ---------- */
  function loadDb() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && d.products && d.suppliers && d.movements) return d;
      }
    } catch (e) { /* fall through to seed */ }
    var fresh = seedDb();
    try { localStorage.setItem(KEY, JSON.stringify(fresh)); } catch (e) { /* ignore */ }
    return fresh;
  }

  function seedDb() {
    var seed = 20260101;
    function rnd() { // small deterministic random generator so the demo always looks the same
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    var suppliers = [
      { id: 's1', name: 'Kelantan Wholesale Sdn Bhd', contact: 'Encik Hafiz', phone: '013-111 2233' },
      { id: 's2', name: 'Timur Food Supply', contact: 'Puan Salmah', phone: '012-333 4455' },
      { id: 's3', name: 'Bersih Mart Distribution', contact: 'Encik Razak', phone: '019-555 6677' }
    ];
    // sku, name, category, supplier, price, reorder level, opening stock, avg units sold/day, restocks [daysAgo, qty]
    var items = [
      ['RC-001', 'Rice 5kg', 'Groceries', 's1', 24.90, 15, 50, 2.0, [[18, 20]]],
      ['RC-002', 'Cooking oil 1kg', 'Groceries', 's1', 6.50, 20, 50, 2.4, [[12, 30]]],
      ['RC-003', 'Sugar 1kg', 'Groceries', 's1', 3.20, 20, 60, 2.2, [[15, 40]]],
      ['RC-004', 'Wheat flour 1kg', 'Groceries', 's1', 2.80, 15, 60, 0.6, []],
      ['DR-001', 'Instant noodles pack', 'Food', 's2', 1.30, 60, 300, 12, [[20, 200], [7, 120]]],
      ['DR-002', 'Canned sardines', 'Food', 's2', 4.50, 20, 30, 1.5, [[10, 10]]],
      ['DR-003', 'UHT milk 1L', 'Drinks', 's2', 6.90, 24, 96, 3.4, [[14, 36]]],
      ['DR-004', 'Tea bags 25s', 'Drinks', 's2', 4.20, 12, 40, 0.5, []],
      ['DR-005', 'Mineral water 1.5L', 'Drinks', 's2', 1.80, 48, 150, 6.5, [[11, 60]]],
      ['HG-001', 'Dishwashing liquid', 'Household', 's3', 5.40, 10, 45, 1.1, [[16, 20]]],
      ['HG-002', 'Laundry detergent 1kg', 'Household', 's3', 13.50, 8, 30, 0.7, []],
      ['HG-003', 'Toilet paper 10 rolls', 'Household', 's3', 11.90, 10, 36, 1.3, [[9, 20]]]
    ];
    var now = Date.now();
    var today0 = startOfToday();
    var products = [], movements = [];
    items.forEach(function (it, idx) {
      var p = {
        id: 'p' + (idx + 1), sku: it[0], name: it[1], category: it[2], supplierId: it[3],
        price: it[4], reorder: it[5], qty: 0
      };
      var bal = 0;
      function push(ts, type, qty, note, who) {
        ts = Math.min(ts, now - 60000);
        var before = bal;
        bal += type === 'in' ? qty : -qty;
        movements.push({
          id: 'm' + movements.length, ts: ts, pid: p.id, pname: p.name, sku: p.sku, type: type, qty: qty,
          delta: bal - before, before: before, after: bal, price: p.price, note: note, by: who
        });
      }
      push(today0 - 30 * DAY + 9 * 3600000, 'in', it[6], 'Opening stock', 'owner');
      for (var d = 29; d >= 0; d--) {
        it[8].forEach(function (r) {
          if (r[0] === d) push(today0 - d * DAY + 10 * 3600000, 'in', r[1], 'Restock from supplier', 'owner');
        });
        var units = Math.round(it[7] * (0.3 + 1.4 * rnd()));
        if (units > 0 && bal > 0) {
          units = Math.min(units, bal);
          push(today0 - d * DAY + (11 + Math.floor(rnd() * 8)) * 3600000, 'out', units, 'Sale', 'staff');
        }
      }
      p.qty = bal;
      products.push(p);
    });
    movements.sort(function (a, b) { return a.ts - b.ts; });
    return { products: products, suppliers: suppliers, movements: movements };
  }

  /* ---------- smart features ---------- */
  function usage30(p) {
    var since = Date.now() - 30 * DAY, sum = 0;
    db.movements.forEach(function (m) { if (m.pid === p.id && m.type === 'out' && m.ts >= since) sum += m.qty; });
    return sum;
  }
  // Reorder rule: suggest an order when stock is at or below the reorder level, or will run out within 7 days.
  // Suggested quantity = 14 days of average sales + reorder level - current stock.
  function suggestions() {
    var list = [];
    db.products.forEach(function (p) {
      var avg = usage30(p) / 30;
      var days = avg > 0 ? p.qty / avg : Infinity;
      if (!(p.qty <= p.reorder || days < 7)) return;
      var order = Math.max(1, Math.ceil(avg * 14 + p.reorder - p.qty));
      list.push({ p: p, avg: avg, days: days, order: order, urgent: p.qty <= 0 || days < 3 });
    });
    list.sort(function (a, b) {
      if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
      return a.days - b.days;
    });
    return list;
  }
  function daysLabel(days) {
    if (days === Infinity) return 'no recent sales';
    if (days <= 0) return 'now';
    return days < 1 ? '< 1 day' : Math.floor(days) + ' day' + (Math.floor(days) === 1 ? '' : 's');
  }

  /* ---------- stock actions ---------- */
  function recordMovement(p, type, qty, note) {
    var before = p.qty, after;
    if (type === 'in') after = before + qty;
    else if (type === 'out') after = before - qty;
    else after = qty; // adjustment: qty = counted quantity
    var amount = type === 'adj' ? Math.abs(after - before) : qty;
    p.qty = after;
    db.movements.push({
      id: uid('m'), ts: Date.now(), pid: p.id, pname: p.name, sku: p.sku, type: type, qty: amount,
      delta: after - before, before: before, after: after, price: p.price, note: note || '', by: user.username
    });
    saveDb();
  }

  /* ---------- rendering ---------- */
  function render() {
    $('#whoLabel').textContent = user.name + ' (' + user.role + ')';
    var btns = document.querySelectorAll('#tabs button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-view') === currentView);
    }
    var v = $('#view');
    if (currentView === 'dashboard') v.innerHTML = viewDashboard();
    else if (currentView === 'products') v.innerHTML = viewProducts();
    else if (currentView === 'stock') v.innerHTML = viewStock();
    else if (currentView === 'suppliers') v.innerHTML = viewSuppliers();
    else if (currentView === 'reports') v.innerHTML = viewReports();
  }

  function viewDashboard() {
    var total = db.products.length, low = 0, out = 0, value = 0;
    db.products.forEach(function (p) {
      var s = statusOf(p);
      if (s === 'low') low++;
      if (s === 'out') out++;
      value += p.qty * p.price;
    });
    var sug = suggestions();
    var recent = db.movements.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 8);

    var h = '<h2>Dashboard</h2><div class="grid stats">' +
      '<div class="card stat"><div class="num">' + total + '</div><div class="lbl">Products</div></div>' +
      '<div class="card stat"><div class="num">' + rm(value) + '</div><div class="lbl">Stock value</div></div>' +
      '<div class="card stat warn"><div class="num">' + low + '</div><div class="lbl">Low stock</div></div>' +
      '<div class="card stat bad"><div class="num">' + out + '</div><div class="lbl">Out of stock</div></div></div>';

    h += '<div class="card"><h3>Smart reorder suggestions</h3>' +
      '<div class="note">Suggested order = 14 days of average sales + reorder level - current stock. Based on the last 30 days.</div>';
    if (!sug.length) {
      h += '<div class="empty">All products have enough stock.</div>';
    } else {
      h += '<div class="tw"><table class="wide"><thead><tr><th>Product</th><th class="num">In stock</th><th class="num">Avg sold / day</th><th>Lasts about</th><th class="num">Suggested order</th><th>Supplier</th><th>Priority</th></tr></thead><tbody>';
      sug.forEach(function (s) {
        h += '<tr><td>' + esc(s.p.name) + '</td><td class="num">' + s.p.qty + '</td><td class="num">' + s.avg.toFixed(1) +
          '</td><td>' + daysLabel(s.days) + '</td><td class="num"><strong>' + s.order + '</strong></td><td>' +
          esc(supplierName(s.p.supplierId)) + '</td><td>' +
          (s.urgent ? '<span class="badge out">Urgent</span>' : '<span class="badge low">Soon</span>') + '</td></tr>';
      });
      h += '</tbody></table></div>';
    }
    h += '</div>';

    h += '<div class="card"><h3>Recent stock movements</h3>';
    if (!recent.length) h += '<div class="empty">No movements yet.</div>';
    else h += movementTable(recent);
    h += '</div>';
    return h;
  }

  function categories() {
    var seen = {}, out = [];
    db.products.forEach(function (p) { if (p.category && !seen[p.category]) { seen[p.category] = 1; out.push(p.category); } });
    return out.sort();
  }

  function viewProducts() {
    var q = uiState.q.toLowerCase(), cat = uiState.cat;
    var list = db.products.filter(function (p) {
      var okQ = !q || p.name.toLowerCase().indexOf(q) > -1 || p.sku.toLowerCase().indexOf(q) > -1;
      return okQ && (!cat || p.category === cat);
    });
    var h = '<h2>Products</h2><div class="card"><div class="toolbar">' +
      '<input type="text" class="grow" id="fQ" placeholder="Search name or SKU" value="' + esc(uiState.q) + '" aria-label="Search products">' +
      '<select id="fCat" aria-label="Filter by category"><option value="">All categories</option>';
    categories().forEach(function (c) {
      h += '<option value="' + esc(c) + '"' + (c === cat ? ' selected' : '') + '>' + esc(c) + '</option>';
    });
    h += '</select>';
    if (isOwner()) h += '<button class="btn" data-action="addProduct">Add product</button>';
    h += '</div>';
    if (!list.length) {
      h += '<div class="empty">No products found.</div>';
    } else {
      h += '<div class="tw"><table class="wide"><thead><tr><th>SKU</th><th>Product</th><th>Category</th><th>Supplier</th><th class="num">Qty</th><th class="num">Reorder at</th><th class="num">Price</th><th>Status</th>' +
        (isOwner() ? '<th></th>' : '') + '</tr></thead><tbody>';
      list.forEach(function (p) {
        h += '<tr><td>' + esc(p.sku) + '</td><td>' + esc(p.name) + '</td><td>' + esc(p.category) + '</td><td>' +
          esc(supplierName(p.supplierId)) + '</td><td class="num">' + p.qty + '</td><td class="num">' + p.reorder +
          '</td><td class="num">' + rm(p.price) + '</td><td>' + statusBadge(p) + '</td>';
        if (isOwner()) {
          h += '<td class="actions"><button class="btn ghost sm" data-action="editProduct" data-id="' + esc(p.id) + '">Edit</button> ' +
            '<button class="btn danger sm" data-action="deleteProduct" data-id="' + esc(p.id) + '">Delete</button></td>';
        }
        h += '</tr>';
      });
      h += '</tbody></table></div>';
    }
    return h + '</div>';
  }

  function movementTable(list) {
    var h = '<div class="tw"><table class="wide"><thead><tr><th>Date</th><th>Product</th><th>Type</th><th class="num">Qty</th><th class="num">Before</th><th class="num">After</th><th>Note</th><th>By</th></tr></thead><tbody>';
    list.forEach(function (m) {
      h += '<tr><td>' + fmtDate(m.ts) + '</td><td>' + esc(m.pname) + '</td><td>' + typeBadge(m.type) +
        '</td><td class="num">' + (m.delta > 0 ? '+' : (m.delta < 0 ? '-' : '')) + m.qty + '</td><td class="num">' + m.before +
        '</td><td class="num">' + m.after + '</td><td>' + esc(m.note) + '</td><td>' + esc(m.by) + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  function viewStock() {
    var h = '<h2>Stock</h2><div class="card"><h3>Record stock movement</h3>';
    if (!db.products.length) {
      h += '<div class="empty">Add a product first.</div></div>';
      return h;
    }
    h += '<form id="moveForm" autocomplete="off"><div class="row2"><div><label for="mProd">Product</label><select id="mProd">';
    db.products.forEach(function (p) {
      h += '<option value="' + esc(p.id) + '">' + esc(p.name) + ' (in stock: ' + p.qty + ')</option>';
    });
    h += '</select></div><div><label for="mType">Type</label><select id="mType">' +
      '<option value="in">Stock in (received)</option><option value="out">Stock out (sold / used)</option>' +
      (isOwner() ? '<option value="adj">Adjustment (counted quantity)</option>' : '') + '</select></div></div>' +
      '<div class="row2"><div><label for="mQty" id="mQtyLbl">Quantity</label><input type="number" id="mQty" min="0" step="1" required></div>' +
      '<div><label for="mNote">Note (optional)</label><input type="text" id="mNote" maxlength="80"></div></div>' +
      '<div class="err" id="mErr" role="alert"></div><button class="btn" type="submit">Save movement</button></form></div>';

    var type = uiState.mType, q = uiState.mQ.toLowerCase();
    var list = db.movements.filter(function (m) {
      return (!type || m.type === type) && (!q || m.pname.toLowerCase().indexOf(q) > -1);
    }).sort(function (a, b) { return b.ts - a.ts; });
    var shown = list.slice(0, 50);
    h += '<div class="card"><h3>Movement history</h3><div class="toolbar">' +
      '<input type="text" class="grow" id="hQ" placeholder="Search product" value="' + esc(uiState.mQ) + '" aria-label="Search history">' +
      '<select id="hType" aria-label="Filter by type"><option value="">All types</option>' +
      '<option value="in"' + (type === 'in' ? ' selected' : '') + '>Stock in</option>' +
      '<option value="out"' + (type === 'out' ? ' selected' : '') + '>Stock out</option>' +
      '<option value="adj"' + (type === 'adj' ? ' selected' : '') + '>Adjustment</option></select></div>';
    h += shown.length ? movementTable(shown) : '<div class="empty">No movements found.</div>';
    if (list.length > shown.length) h += '<div class="note">Showing the latest 50 of ' + list.length + ' movements.</div>';
    return h + '</div>';
  }

  function viewSuppliers() {
    var h = '<h2>Suppliers</h2><div class="card">';
    if (isOwner()) h += '<div class="toolbar"><button class="btn" data-action="addSupplier">Add supplier</button></div>';
    if (!db.suppliers.length) {
      h += '<div class="empty">No suppliers yet.</div>';
    } else {
      h += '<div class="tw"><table class="wide"><thead><tr><th>Name</th><th>Contact person</th><th>Phone</th><th class="num">Products</th>' +
        (isOwner() ? '<th></th>' : '') + '</tr></thead><tbody>';
      db.suppliers.forEach(function (s) {
        var n = db.products.filter(function (p) { return p.supplierId === s.id; }).length;
        h += '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.contact) + '</td><td>' + esc(s.phone) + '</td><td class="num">' + n + '</td>';
        if (isOwner()) {
          h += '<td class="actions"><button class="btn ghost sm" data-action="editSupplier" data-id="' + esc(s.id) + '">Edit</button> ' +
            '<button class="btn danger sm" data-action="deleteSupplier" data-id="' + esc(s.id) + '">Delete</button></td>';
        }
        h += '</tr>';
      });
      h += '</tbody></table></div>';
    }
    if (!isOwner()) h += '<div class="note">Only the owner can change supplier records.</div>';
    return h + '</div>';
  }

  function reportData() {
    var period = uiState.period;
    var since = period === 'daily' ? startOfToday() : Date.now() - (period === 'weekly' ? 7 : 30) * DAY;
    var inUnits = 0, outUnits = 0, sales = 0, byProd = {};
    db.movements.forEach(function (m) {
      if (m.ts < since) return;
      if (m.type === 'in') inUnits += m.qty;
      if (m.type === 'out') {
        outUnits += m.qty;
        sales += m.qty * m.price;
        byProd[m.pid] = (byProd[m.pid] || 0) + m.qty;
      }
    });
    var fast = Object.keys(byProd).map(function (id) { return { p: findProduct(id), name: (findProduct(id) || {}).name, qty: byProd[id] }; })
      .filter(function (x) { return x.p; })
      .sort(function (a, b) { return b.qty - a.qty; }).slice(0, 5);
    var slow = db.products.filter(function (p) { return p.qty > 0 && !byProd[p.id]; })
      .sort(function (a, b) { return b.qty * b.price - a.qty * a.price; }).slice(0, 5);
    var byCat = {};
    db.products.forEach(function (p) {
      byCat[p.category] = byCat[p.category] || { n: 0, qty: 0, value: 0 };
      byCat[p.category].n++; byCat[p.category].qty += p.qty; byCat[p.category].value += p.qty * p.price;
    });
    return { since: since, inUnits: inUnits, outUnits: outUnits, sales: sales, fast: fast, slow: slow, byCat: byCat };
  }

  function viewReports() {
    if (!isOwner()) {
      return '<h2>Reports</h2><div class="card"><div class="empty">Reports are available to the owner only.</div></div>';
    }
    var r = reportData();
    var labels = { daily: 'Today', weekly: 'Last 7 days', monthly: 'Last 30 days' };
    var h = '<h2>Reports</h2><div class="card"><div class="toolbar">' +
      '<select id="rPeriod" aria-label="Report period">' +
      ['daily', 'weekly', 'monthly'].map(function (k) {
        return '<option value="' + k + '"' + (uiState.period === k ? ' selected' : '') + '>' + labels[k] + '</option>';
      }).join('') + '</select>' +
      '<button class="btn ghost" data-action="exportStock">Copy stock (CSV)</button>' +
      '<button class="btn ghost" data-action="exportMoves">Copy movements (CSV)</button></div>' +
      '<div class="grid stats">' +
      '<div class="card stat"><div class="num">' + r.inUnits + '</div><div class="lbl">Units received</div></div>' +
      '<div class="card stat"><div class="num">' + r.outUnits + '</div><div class="lbl">Units sold / used</div></div>' +
      '<div class="card stat"><div class="num">' + rm(r.sales) + '</div><div class="lbl">Sales value</div></div></div></div>';

    h += '<div class="grid two"><div class="card"><h3>Fast-moving items</h3>';
    if (!r.fast.length) h += '<div class="empty">No sales in this period.</div>';
    else {
      h += '<div class="tw"><table><thead><tr><th>Product</th><th class="num">Units sold</th></tr></thead><tbody>';
      r.fast.forEach(function (x) { h += '<tr><td>' + esc(x.name) + '</td><td class="num">' + x.qty + '</td></tr>'; });
      h += '</tbody></table></div>';
    }
    h += '</div><div class="card"><h3>Slow-moving items</h3><div class="note">In stock but not sold in this period.</div>';
    if (!r.slow.length) h += '<div class="empty">None. Every product with stock had sales.</div>';
    else {
      h += '<div class="tw"><table><thead><tr><th>Product</th><th class="num">In stock</th><th class="num">Value</th></tr></thead><tbody>';
      r.slow.forEach(function (p) { h += '<tr><td>' + esc(p.name) + '</td><td class="num">' + p.qty + '</td><td class="num">' + rm(p.qty * p.price) + '</td></tr>'; });
      h += '</tbody></table></div>';
    }
    h += '</div></div><div class="card"><h3>Stock value by category</h3><div class="tw"><table><thead><tr><th>Category</th><th class="num">Products</th><th class="num">Units</th><th class="num">Value</th></tr></thead><tbody>';
    Object.keys(r.byCat).sort().forEach(function (c) {
      var x = r.byCat[c];
      h += '<tr><td>' + esc(c) + '</td><td class="num">' + x.n + '</td><td class="num">' + x.qty + '</td><td class="num">' + rm(x.value) + '</td></tr>';
    });
    h += '</tbody></table></div></div>';
    h += '<div class="card"><h3>Demo data</h3><div class="note">Restore the sample products and sales history. This removes all changes made in this browser.</div>' +
      '<div style="margin-top:.6rem"><button class="btn danger" data-action="resetData">Reset sample data</button></div></div>';
    return h;
  }

  /* ---------- dialogs ---------- */
  function openDialog(html) {
    var d = $('#dlg');
    d.innerHTML = html;
    if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); } else d.setAttribute('open', '');
    var first = d.querySelector('input,select,button');
    if (first) first.focus();
  }
  function closeDialog() {
    var d = $('#dlg');
    if (typeof d.close === 'function') { if (d.open) d.close(); } else d.removeAttribute('open');
    d.innerHTML = '';
  }
  function productDialog(p) {
    var editing = !!p;
    p = p || { sku: '', name: '', category: '', supplierId: db.suppliers.length ? db.suppliers[0].id : '', qty: 0, reorder: 10, price: 0 };
    var opts = '<option value="">- none -</option>' + db.suppliers.map(function (s) {
      return '<option value="' + esc(s.id) + '"' + (s.id === p.supplierId ? ' selected' : '') + '>' + esc(s.name) + '</option>';
    }).join('');
    var cats = categories().map(function (c) { return '<option value="' + esc(c) + '">'; }).join('');
    openDialog('<form id="productForm" data-id="' + esc(p.id || '') + '" autocomplete="off"><h3>' + (editing ? 'Edit product' : 'Add product') + '</h3>' +
      '<div class="row2"><div><label for="pSku">SKU</label><input type="text" id="pSku" maxlength="20" required value="' + esc(p.sku) + '"></div>' +
      '<div><label for="pName">Product name</label><input type="text" id="pName" maxlength="60" required value="' + esc(p.name) + '"></div></div>' +
      '<div class="row2"><div><label for="pCat">Category</label><input type="text" id="pCat" list="catList" maxlength="30" required value="' + esc(p.category) + '"><datalist id="catList">' + cats + '</datalist></div>' +
      '<div><label for="pSup">Supplier</label><select id="pSup">' + opts + '</select></div></div>' +
      '<div class="row2"><div><label for="pPrice">Unit price (RM)</label><input type="number" id="pPrice" min="0" step="0.01" required value="' + esc(p.price) + '"></div>' +
      '<div><label for="pReorder">Reorder level</label><input type="number" id="pReorder" min="0" step="1" required value="' + esc(p.reorder) + '"></div></div>' +
      (editing ? '<div class="note" style="margin-top:.5rem">Current stock is ' + p.qty + '. Change it on the Stock page.</div>'
        : '<label for="pQty">Opening stock</label><input type="number" id="pQty" min="0" step="1" required value="0">') +
      '<div class="err" id="pErr" role="alert"></div><div class="dlg-actions"><button type="button" class="btn ghost" data-action="closeDlg">Cancel</button><button type="submit" class="btn">Save</button></div></form>');
  }
  function supplierDialog(s) {
    var editing = !!s;
    s = s || { name: '', contact: '', phone: '' };
    openDialog('<form id="supplierForm" data-id="' + esc(s.id || '') + '" autocomplete="off"><h3>' + (editing ? 'Edit supplier' : 'Add supplier') + '</h3>' +
      '<label for="sName">Supplier name</label><input type="text" id="sName" maxlength="60" required value="' + esc(s.name) + '">' +
      '<div class="row2"><div><label for="sContact">Contact person</label><input type="text" id="sContact" maxlength="40" value="' + esc(s.contact) + '"></div>' +
      '<div><label for="sPhone">Phone</label><input type="text" id="sPhone" maxlength="20" value="' + esc(s.phone) + '"></div></div>' +
      '<div class="err" id="sErr" role="alert"></div><div class="dlg-actions"><button type="button" class="btn ghost" data-action="closeDlg">Cancel</button><button type="submit" class="btn">Save</button></div></form>');
  }
  function confirmDialog(message, action, id) {
    openDialog('<h3>Please confirm</h3><p>' + esc(message) + '</p><div class="dlg-actions">' +
      '<button type="button" class="btn ghost" data-action="closeDlg">Cancel</button>' +
      '<button type="button" class="btn danger" data-action="' + action + '" data-id="' + esc(id || '') + '">Yes, continue</button></div>');
  }

  /* ---------- events ---------- */
  document.addEventListener('click', function (e) {
    var tab = e.target.closest ? e.target.closest('[data-view]') : null;
    if (tab) { currentView = tab.getAttribute('data-view'); render(); return; }
    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    var action = el.getAttribute('data-action'), id = el.getAttribute('data-id');
    if (action === 'logout') {
      SIMS_AUTH.logout();
      window.location.replace('login.html');
    } else if (action === 'closeDlg') closeDialog();
    else if (action === 'addProduct' && isOwner()) productDialog(null);
    else if (action === 'editProduct' && isOwner()) productDialog(findProduct(id));
    else if (action === 'deleteProduct' && isOwner()) {
      var p = findProduct(id);
      if (p) confirmDialog('Delete "' + p.name + '"? Its stock history stays in the movement log.', 'doDeleteProduct', id);
    } else if (action === 'doDeleteProduct' && isOwner()) {
      db.products = db.products.filter(function (x) { return x.id !== id; });
      saveDb(); closeDialog(); render(); toast('Product deleted');
    } else if (action === 'addSupplier' && isOwner()) supplierDialog(null);
    else if (action === 'editSupplier' && isOwner()) supplierDialog(findSupplier(id));
    else if (action === 'deleteSupplier' && isOwner()) {
      var s = findSupplier(id);
      if (s) confirmDialog('Delete supplier "' + s.name + '"? Products linked to it will have no supplier.', 'doDeleteSupplier', id);
    } else if (action === 'doDeleteSupplier' && isOwner()) {
      db.suppliers = db.suppliers.filter(function (x) { return x.id !== id; });
      db.products.forEach(function (p) { if (p.supplierId === id) p.supplierId = ''; });
      saveDb(); closeDialog(); render(); toast('Supplier deleted');
    } else if (action === 'exportStock' && isOwner()) {
      var rows = [['SKU', 'Product', 'Category', 'Supplier', 'Quantity', 'Reorder level', 'Unit price (RM)', 'Stock value (RM)', 'Status']];
      db.products.forEach(function (p) {
        rows.push([p.sku, p.name, p.category, supplierName(p.supplierId), p.qty, p.reorder, p.price.toFixed(2), (p.qty * p.price).toFixed(2), statusOf(p)]);
      });
      showCsv('Stock list (CSV)', rows);
    } else if (action === 'exportMoves' && isOwner()) {
      var mr = [['Date', 'SKU', 'Product', 'Type', 'Quantity', 'Before', 'After', 'Note', 'By']];
      db.movements.slice().sort(function (a, b) { return a.ts - b.ts; }).forEach(function (m) {
        mr.push([new Date(m.ts).toISOString(), m.sku, m.pname, m.type, m.qty, m.before, m.after, m.note, m.by]);
      });
      showCsv('Stock movements (CSV)', mr);
    } else if (action === 'copyCsv') {
      var box = $('#csvBox'), msg = $('#csvMsg');
      var fallback = function () {
        if (box) { box.focus(); box.select(); }
        if (msg) msg.textContent = 'Text selected. Press Ctrl+C, or hold and choose Copy on a phone.';
      };
      try {
        navigator.clipboard.writeText(lastCsv).then(function () { if (msg) msg.textContent = 'Copied to clipboard.'; }, fallback);
      } catch (err) { fallback(); }
    } else if (action === 'resetData' && isOwner()) {
      confirmDialog('Reset to the sample data? All changes in this browser will be lost.', 'doReset');
    } else if (action === 'doReset' && isOwner()) {
      db = seedDb(); saveDb(); closeDialog(); render(); toast('Sample data restored');
    }
  });

  document.addEventListener('input', function (e) {
    var id = e.target.id;
    if (id === 'fQ') { uiState.q = e.target.value; renderKeepFocus('fQ'); }
    else if (id === 'hQ') { uiState.mQ = e.target.value; renderKeepFocus('hQ'); }
  });
  document.addEventListener('change', function (e) {
    var id = e.target.id;
    if (id === 'fCat') { uiState.cat = e.target.value; render(); }
    else if (id === 'hType') { uiState.mType = e.target.value; render(); }
    else if (id === 'rPeriod') { uiState.period = e.target.value; render(); }
    else if (id === 'mType') updateQtyLabel();
  });
  function renderKeepFocus(id) {
    var pos = $('#' + id).selectionStart;
    render();
    var el = $('#' + id);
    if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (err) { /* ignore */ } }
  }
  function updateQtyLabel() {
    var t = $('#mType').value;
    $('#mQtyLbl').textContent = t === 'adj' ? 'Counted quantity' : 'Quantity';
  }

  // Forms are handled by script so they also work in sandboxed previews that block normal form submission.
  function handleForm(f) {
    if (f.id === 'moveForm') return doMove();
    if (f.id === 'productForm') return doSaveProduct(f);
    if (f.id === 'supplierForm') return doSaveSupplier(f);
  }
  document.addEventListener('submit', function (e) {
    e.preventDefault();
    handleForm(e.target);
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button[type="submit"]') : null;
    if (b && b.form) { e.preventDefault(); handleForm(b.form); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var t = e.target;
    if (t && t.tagName === 'INPUT' && t.form) { e.preventDefault(); handleForm(t.form); }
  });

  function doMove() {
    var p = findProduct($('#mProd').value), type = $('#mType').value, qtyRaw = $('#mQty').value, note = $('#mNote').value.trim();
    var err = $('#mErr'), qty = Number(qtyRaw);
    err.textContent = '';
    if (!p) { err.textContent = 'Choose a product.'; return; }
    if (qtyRaw === '' || !isFinite(qty) || qty % 1 !== 0 || qty < 0) { err.textContent = 'Enter a whole number of 0 or more.'; return; }
    if (type !== 'adj' && qty === 0) { err.textContent = 'Quantity must be at least 1.'; return; }
    if (type === 'out' && qty > p.qty) { err.textContent = 'Not enough stock. Only ' + p.qty + ' left.'; return; }
    if (type === 'adj' && !isOwner()) { err.textContent = 'Only the owner can adjust stock.'; return; }
    recordMovement(p, type, qty, note);
    var s = statusOf(p);
    render();
    toast(s === 'ok' ? 'Movement saved' : (s === 'out' ? 'Saved. ' + p.name + ' is now out of stock.' : 'Saved. ' + p.name + ' is low on stock.'));
  }

  function doSaveProduct(f) {
    if (!isOwner()) return;
    var id = f.getAttribute('data-id'), err = $('#pErr');
    var sku = $('#pSku').value.trim(), name = $('#pName').value.trim(), cat = $('#pCat').value.trim();
    var price = Number($('#pPrice').value), reorder = Number($('#pReorder').value);
    var qty = id ? null : Number($('#pQty').value);
    if (!sku || !name || !cat) { err.textContent = 'SKU, name and category are required.'; return; }
    if (!isFinite(price) || price < 0) { err.textContent = 'Price must be 0 or more.'; return; }
    if (!isFinite(reorder) || reorder < 0 || reorder % 1 !== 0) { err.textContent = 'Reorder level must be a whole number.'; return; }
    if (!id && (!isFinite(qty) || qty < 0 || qty % 1 !== 0)) { err.textContent = 'Opening stock must be a whole number.'; return; }
    var dup = db.products.some(function (x) { return x.sku.toLowerCase() === sku.toLowerCase() && x.id !== id; });
    if (dup) { err.textContent = 'This SKU is already used.'; return; }
    if (id) {
      var p = findProduct(id);
      p.sku = sku; p.name = name; p.category = cat; p.price = Math.round(price * 100) / 100; p.reorder = reorder;
      p.supplierId = $('#pSup').value;
    } else {
      var np = { id: uid('p'), sku: sku, name: name, category: cat, supplierId: $('#pSup').value, price: Math.round(price * 100) / 100, reorder: reorder, qty: 0 };
      db.products.push(np);
      if (qty > 0) recordMovement(np, 'in', qty, 'Opening stock');
    }
    saveDb(); closeDialog(); render(); toast('Product saved');
  }

  function doSaveSupplier(f) {
    if (!isOwner()) return;
    var id = f.getAttribute('data-id'), err = $('#sErr');
    var name = $('#sName').value.trim(), contact = $('#sContact').value.trim(), phone = $('#sPhone').value.trim();
    if (!name) { err.textContent = 'Supplier name is required.'; return; }
    if (id) {
      var s = findSupplier(id);
      s.name = name; s.contact = contact; s.phone = phone;
    } else {
      db.suppliers.push({ id: uid('s'), name: name, contact: contact, phone: phone });
    }
    saveDb(); closeDialog(); render(); toast('Supplier saved');
  }

  render();
})();
