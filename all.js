/**
 * ==========================================
 * 請在此替換您的 CLIENT_ID 與 SPREADSHEET_ID
 * ==========================================
 */
const CLIENT_ID = '234412238648-urlqenjb0gjhcto01rr506tar75c7484.apps.googleusercontent.com';
const SPREADSHEET_ID = '1dKKxN47h_J9Wb1shew1PoTYg9i0oQqmwReq7iXqxKzI';

// Google API Scope: 需要 Sheets 讀寫權限以及取得 Email 的權限
const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email';
const DISCOVERY_DOCS = ["https://sheets.googleapis.com/$discovery/rest?version=v4"];

let tokenClient;
let gapiInited = false;
let gisInited = false;
let accessToken = null;

// App 狀態
let currentUser = null; // { name, email, role }
let rawMenu = []; // [餐點, 餐點類型, 飢餓程度]
let todaySpecial = null; // { selectedMeals: [], calendarStatus: {} }

// DOM Elements
const domLoginSection = document.getElementById('login-section');
const domMainSection = document.getElementById('main-section');
const domAuthButton = document.getElementById('auth-button');
const domLogoutButton = document.getElementById('logout-button');
const domSysMsg = document.getElementById('sys-msg');

window.onload = function () {
  loadAuthFromStorage();

  // 為了防止 API 還沒載入完使用者就點擊
  domAuthButton.addEventListener('click', handleAuthClick);
  domLogoutButton.addEventListener('click', handleSignoutClick);
};

/**
 * ==========================================
 * 初始化 Google API 與 Identity Services
 * ==========================================
 */
function gapiLoaded() {
  gapi.load('client', initializeGapiClient);
}

async function initializeGapiClient() {
  await gapi.client.init({
    discoveryDocs: DISCOVERY_DOCS,
  });
  gapiInited = true;
  maybeEnableAuth();
}

function gisLoaded() {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID,
    scope: SCOPES,
    callback: async (resp) => {
      if (resp.error !== undefined) {
        showMsg(domSysMsg, `登入失敗: ${resp.error}`);
        throw (resp);
      }
      accessToken = resp.access_token;

      // 獲取使用者 Email
      try {
        const userInfoResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` }
        });
        const userInfo = await userInfoResp.json();

        // 驗證並登入
        await loginFlow(userInfo.email, accessToken);
      } catch (err) {
        showMsg(domSysMsg, '無法取得使用者資訊');
      }
    },
  });
  gisInited = true;
  maybeEnableAuth();
}

function maybeEnableAuth() {
  if (gapiInited && gisInited) {
    if (accessToken) {
      // 若已有 token (從 localStorage 中復原)
      gapi.client.setToken({ access_token: accessToken });
    }
  }
}

function handleAuthClick() {
  if (!CLIENT_ID.includes('apps.googleusercontent.com')) {
    alert("請先在 all.js 中設定您的 CLIENT_ID 與 SPREADSHEET_ID！");
    return;
  }
  tokenClient.requestAccessToken({ prompt: 'consent' });
}

function handleSignoutClick() {
  const token = gapi.client.getToken();
  if (token !== null) {
    google.accounts.oauth2.revoke(token.access_token);
    gapi.client.setToken('');
  }
  localStorage.removeItem('app_session');
  location.reload();
}

/**
 * ==========================================
 * 應用程式認證與資料流
 * ==========================================
 */
async function loginFlow(email, token) {
  showMsg(domSysMsg, '驗證中...');

  // 確保存入 localStorage，效期為 30 天
  const sessionData = {
    email,
    token,
    expiry: Date.now() + (30 * 24 * 60 * 60 * 1000)
  };
  localStorage.setItem('app_session', JSON.stringify(sessionData));

  // 檢查權限
  gapi.client.setToken({ access_token: token });
  try {
    const response = await gapi.client.sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: 'users!A2:C',
    });

    const rows = response.result.values;
    if (!rows || rows.length === 0) {
      throw new Error("找不到任何使用者");
    }

    const userRows = rows.filter(row => row[1] === email);
    if (!userRows || userRows.length === 0) {
      alert("您的 Email 不在授權名單內！");
      handleSignoutClick();
      return;
    }

    // 彙總可能寫成多行或單行包含多種權限的字串
    const allRoles = userRows.map(row => row[2] || '').join(',');
    const isManager = allRoles.includes('管理');
    const isGourmet = allRoles.includes('饕客') || !isManager; // 如果沒寫管理者，預設給予饕客權限

    currentUser = {
      name: userRows[0][0],
      email: userRows[0][1],
      isManager: isManager,
      isGourmet: isGourmet,
    };

    renderUserHeader();
    await loadAppData();

  } catch (err) {
    console.error(err);
    alert('發生錯誤或無試算表存取權限。' + err.message);
  }
}

function loadAuthFromStorage() {
  const session = localStorage.getItem('app_session');
  if (session) {
    const data = JSON.parse(session);
    if (Date.now() < data.expiry) {
      accessToken = data.token;
      // 等待 gapi 載入完成後會自動放入 gapi.client.setToken => 避免直接呼叫失敗，我們用 setTimeout 確認
      const checkGapi = setInterval(() => {
        if (gapiInited) {
          clearInterval(checkGapi);
          loginFlow(data.email, data.token);
        }
      }, 200);
    } else {
      localStorage.removeItem('app_session');
    }
  }
}

async function loadAppData() {
  // 切換畫面
  domLoginSection.classList.remove('active');
  domLoginSection.classList.add('hidden');
  domMainSection.classList.remove('hidden');
  domSysMsg.classList.add('hidden');

  if (currentUser.isManager) {
    document.getElementById('admin-panel').classList.remove('hidden');
    await loadMenuForAdmin();
  } 
  
  if (currentUser.isGourmet) {
    document.getElementById('gourmet-panel').classList.remove('hidden');
    await loadTodaySpecialAndMenu();
  }
}

/**
 * ==========================================
 * 管理者功能 (Admin)
 * ==========================================
 */
async function loadMenuForAdmin() {
  try {
    const resMenu = await gapi.client.sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: 'menu!A2:C',
    });
    rawMenu = resMenu.result.values || [];
  } catch (e) { console.error('Menu load error', e); }

  try {
    const resSpecial = await gapi.client.sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: 'today special!A2:B',
    });
    const rows = resSpecial.result.values || [];
    todaySpecial = parseTodaySpecial(rows);
  } catch (e) { console.error('Today special load error', e); }

  renderAdminMenuOptions();
  renderAdminCalendar();

  document.getElementById('admin-save-btn').onclick = saveAdminSettings;
}

function renderAdminMenuOptions() {
  const container = document.getElementById('admin-menu-list');
  container.innerHTML = '';

  rawMenu.forEach(item => {
    const mealName = item[0];
    const isChecked = todaySpecial.selectedMeals.includes(mealName);

    const label = document.createElement('label');
    label.className = 'checkbox-label';
    label.innerHTML = `<input type="checkbox" value="${mealName}" ${isChecked ? 'checked' : ''}><span>${mealName} (${item[1]})</span>`;
    container.appendChild(label);
  });
}

function renderAdminCalendar() {
  const container = document.getElementById('admin-calendar');
  container.innerHTML = buildCalendarHTML(todaySpecial.calendarStatus, true);

  // 綁定點擊事件
  container.querySelectorAll('.cal-day:not(.disabled)').forEach(dayEl => {
    dayEl.addEventListener('click', function () {
      const date = this.dataset.date;
      CycleStatus(date, this);
    });
  });
}

function CycleStatus(date, el) {
  // 順序: 無 -> 危險期 -> 安全期 -> 可以無套套 -> 無
  let current = todaySpecial.calendarStatus[date] || '';
  el.classList.remove('status-danger', 'status-safe', 'status-raw');

  if (current === '') {
    current = '危險期';
    el.classList.add('status-danger');
  } else if (current === '危險期') {
    current = '安全期';
    el.classList.add('status-safe');
  } else if (current === '安全期') {
    current = '可以無套套!';
    el.classList.add('status-raw');
  } else {
    current = '';
  }

  if (current === '') {
    delete todaySpecial.calendarStatus[date];
  } else {
    todaySpecial.calendarStatus[date] = current;
  }
}

async function saveAdminSettings() {
  const btn = document.getElementById('admin-save-btn');
  btn.innerText = "儲存中...";
  btn.disabled = true;

  // 整理要存的資料
  const selectedCheckboxes = document.querySelectorAll('#admin-menu-list input[type="checkbox"]:checked');
  const selectedMeals = Array.from(selectedCheckboxes).map(cb => cb.value);

  const statusArr = Object.keys(todaySpecial.calendarStatus).map(date => {
    return `${date}:${todaySpecial.calendarStatus[date]}`;
  });

  // 組裝寫回 Sheet 的陣列 (因為行數可能不同，取較長者，空位補字串)
  const maxRows = Math.max(selectedMeals.length, statusArr.length);
  const values = [];
  for (let i = 0; i < maxRows; i++) {
    values.push([
      selectedMeals[i] || '',
      statusArr[i] || ''
    ]);
  }

  try {
    // 1. 清空舊資料
    await gapi.client.sheets.spreadsheets.values.clear({
      spreadsheetId: SPREADSHEET_ID,
      range: 'today special!A2:B',
    });

    // 2. 寫入新資料
    if (values.length > 0) {
      await gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: 'today special!A2:B',
        valueInputOption: 'USER_ENTERED',
        resource: { values }
      });
    }

    alert('儲存成功！');
  } catch (err) {
    console.error(err);
    alert('儲存失敗');
  } finally {
    btn.innerText = "儲存設定";
    btn.disabled = false;
  }
}

/**
 * ==========================================
 * 饕客功能 (Gourmet)
 * ==========================================
 */
async function loadTodaySpecialAndMenu() {
  try {
    const [resMenu, resSpecial, resOrders] = await Promise.all([
      gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: 'menu!A2:C' }),
      gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: 'today special!A2:B' }),
      gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: 'Orders!A:F' })
    ]);

    rawMenu = resMenu.result.values || [];
    todaySpecial = parseTodaySpecial(resSpecial.result.values || []);

    // 過濾出今天開放的餐點
    const availableMeals = rawMenu.filter(item => todaySpecial.selectedMeals.includes(item[0]));

    renderGourmetMenu(availableMeals);
    renderGourmetCalendar(availableMeals);
    renderMyOrders(resOrders.result.values || []);

  } catch (e) {
    console.error(e);
    alert('讀取資料失敗');
  }
}

function renderGourmetMenu(availableMeals) {
  const container = document.getElementById('gourmet-menu-list');
  container.innerHTML = '';

  if (availableMeals.length === 0) {
    container.innerHTML = '<li class="list-item"><div class="list-item-content">今日無供應餐點</div></li>';
    return;
  }

  availableMeals.forEach(item => {
    container.innerHTML += `
      <li class="list-item">
        <div class="list-item-content">
          <h4>${item[0]}</h4>
          <p>類型: ${item[1]} / 飢餓度: ${item[2] || '無'}</p>
        </div>
      </li>
    `;
  });
}

function renderGourmetCalendar(availableMeals) {
  const container = document.getElementById('gourmet-calendar');
  container.innerHTML = buildCalendarHTML(todaySpecial.calendarStatus, false);

  // 綁定點擊事件 開啟訂單表單
  container.querySelectorAll('.cal-day:not(.disabled)').forEach(dayEl => {
    dayEl.addEventListener('click', function () {
      // 移除其他人的選取狀態
      document.querySelectorAll('.cal-day').forEach(el => el.classList.remove('selected-date'));
      this.classList.add('selected-date');

      const date = this.dataset.date;
      openOrderForm(date, availableMeals);
    });
  });
}

function openOrderForm(date, availableMeals) {
  const formContainer = document.getElementById('order-form-container');
  formContainer.classList.remove('hidden');
  document.getElementById('selected-date-display').innerText = date;
  document.getElementById('order-date').value = date;

  // 建立下拉選單
  const select = document.getElementById('order-meal');
  select.innerHTML = '<option value="" disabled selected>請選擇餐點</option>';
  availableMeals.forEach(item => {
    select.innerHTML += `<option value="${item[0]}">${item[0]}</option>`;
  });

  // 連動
  select.onchange = function () {
    const meal = availableMeals.find(i => i[0] === this.value);
    if (meal) {
      document.getElementById('order-type').value = meal[1];
      document.getElementById('order-hungry').value = meal[2] || '';
    }
  };

  document.getElementById('order-form').onsubmit = handleOrderSubmit;
}

async function handleOrderSubmit(e) {
  e.preventDefault();

  const submitBtn = e.target.querySelector('button');
  submitBtn.disabled = true;
  submitBtn.innerText = "送出中...";

  const timeStr = new Date().toLocaleString('zh-TW', { hour12: false });
  const mealName = document.getElementById('order-meal').value;
  const hungry = document.getElementById('order-hungry').value;
  const orderDate = document.getElementById('order-date').value;
  const note = document.getElementById('order-note').value;

  const values = [
    [timeStr, mealName, hungry, orderDate, note, currentUser.email]
  ];

  try {
    await gapi.client.sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: 'Orders!A:F',
      valueInputOption: 'USER_ENTERED',
      resource: { values }
    });
    alert('訂單已送出！');
    e.target.reset();
    document.getElementById('order-form-container').classList.add('hidden');
    document.querySelectorAll('.cal-day').forEach(el => el.classList.remove('selected-date'));

    // 重新戴入訂單
    const resOrders = await gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: 'Orders!A:F' });
    renderMyOrders(resOrders.result.values || []);

  } catch (err) {
    console.error(err);
    alert('送出失敗');
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerText = "送出訂單";
  }
}

function renderMyOrders(allOrdersArr) {
  const container = document.getElementById('my-orders-list');
  container.innerHTML = '';

  // 找出自己的紀錄，並保留原始 Row Index 以供刪除 (Sheet Row=Index+1)
  const myOrders = [];
  allOrdersArr.forEach((row, index) => {
    if (index === 0) return; // 跳過標題
    // Check email at [5]
    if (row[5] === currentUser.email) {
      myOrders.push({
        rowIndex: index + 1, // Sheet row
        time: row[0],
        meal: row[1],
        date: row[3],
        note: row[4] || ''
      });
    }
  });

  if (myOrders.length === 0) {
    container.innerHTML = '<li class="list-item"><div class="list-item-content">尚無訂單紀錄</div></li>';
    return;
  }

  myOrders.forEach(order => {
    const li = document.createElement('li');
    li.className = 'list-item';
    li.innerHTML = `
      <div class="list-item-content">
        <h4>${order.date} - ${order.meal}</h4>
        <p>點餐時間: ${order.time} | 備註: ${order.note}</p>
      </div>
      <button class="btn danger-btn" onclick="deleteOrder(${order.rowIndex})">刪除</button>
    `;
    container.appendChild(li);
  });
}

window.deleteOrder = async function (rowIndex) {
  if (!confirm("確定要刪除這筆訂單嗎？")) return;

  try {
    // 由於我們不能直接刪除 Row，最簡單且安全的方法是 Clear 該行資料 (讓它變空行)
    await gapi.client.sheets.spreadsheets.values.clear({
      spreadsheetId: SPREADSHEET_ID,
      range: `Orders!A${rowIndex}:F${rowIndex}`
    });
    alert('刪除成功');
    const resOrders = await gapi.client.sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: 'Orders!A:F' });
    renderMyOrders(resOrders.result.values || []);
  } catch (e) {
    console.error(e);
    alert('刪除失敗');
  }
}

/**
 * ==========================================
 * 共用 Utility 函數
 * ==========================================
 */
function renderUserHeader() {
  document.getElementById('user-name').innerText = currentUser.name;
  
  let rolesDisplay = [];
  if (currentUser.isManager) rolesDisplay.push('管理者');
  if (currentUser.isGourmet) rolesDisplay.push('饕客');
  
  document.getElementById('user-role').innerText = rolesDisplay.join(' / ');
}

function showMsg(el, text) {
  el.innerText = text;
  el.classList.remove('hidden');
}

// 解析 Today Special [ [餐點名, 日期:狀態], ... ]
function parseTodaySpecial(rows) {
  const selectedMeals = [];
  const calendarStatus = {};

  rows.forEach(row => {
    if (row[0]) selectedMeals.push(row[0]);
    if (row[1]) {
      // 解析 "YYYY-MM-DD:狀態"
      const parts = row[1].split(':');
      if (parts.length === 2) {
        calendarStatus[parts[0]] = parts[1];
      }
    }
  });

  return { selectedMeals, calendarStatus };
}

// 產生簡單的行事曆 HTML (顯示當月與下個月的簡單版)
function buildCalendarHTML(statusMap, isAdmin) {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth(); // 0-based

  // 取得本月與上個月需要顯示的格子
  let html = '';
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  days.forEach(d => html += `<div class="cal-day-header">${d}</div>`);

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // 填補月初的空白
  for (let i = 0; i < firstDay; i++) {
    html += `<div class="cal-day disabled"></div>`;
  }

  // 填補日子
  for (let i = 1; i <= daysInMonth; i++) {
    // format YYYY/MM/DD
    const mStr = String(month + 1).padStart(2, '0');
    const dStr = String(i).padStart(2, '0');
    const dateStr = `${year}/${mStr}/${dStr}`;

    let statusClass = '';
    if (statusMap[dateStr] === '危險期') statusClass = 'status-danger';
    if (statusMap[dateStr] === '安全期') statusClass = 'status-safe';
    if (statusMap[dateStr] === '可以無套套!') statusClass = 'status-raw';

    // 如果是過去的日子，讓它變灰(除非是 Admin 想亂改)
    const thisDate = new Date(year, month, i);
    today.setHours(0, 0, 0, 0);
    const isPast = thisDate < today;
    const disabledClass = (isPast && !isAdmin) ? 'disabled' : '';

    html += `<div class="cal-day ${statusClass} ${disabledClass}" data-date="${dateStr}">${i}</div>`;
  }

  return html;
}

// 掛載 Google Script callback
const script1 = document.createElement('script');
script1.src = "https://apis.google.com/js/api.js";
script1.onload = gapiLoaded;
document.head.appendChild(script1);

const script2 = document.createElement('script');
script2.src = "https://accounts.google.com/gsi/client";
script2.onload = gisLoaded;
document.head.appendChild(script2);
