/**
 * Starter documents for the Mini App Builder. User code is a single HTML
 * fragment (styles + markup + one <script>) that runs in the sandboxed
 * preview iframe. Inside it, `fetch('/mock-api/…')` and the `App` helper
 * (login/register/me/logout/request shortcuts issued by the bridge prelude)
 * talk to the real mock API. Templates intentionally avoid backticks and
 * `${}` so they embed safely in TypeScript template literals.
 */

export const BLANK_MINIAPP_HTML = `<div style="font-family:system-ui,sans-serif;padding:20px">
  <h1 style="font-size:22px;margin:0 0 8px">แอปของฉัน</h1>
  <p id="who">กำลังตรวจสถานะ...</p>
</div>
<script>
async function init() {
  const user = await App.me();
  document.getElementById('who').textContent = user
    ? 'สวัสดี ' + user.name + ' (' + user.role + ')'
    : 'ยังไม่ได้เข้าสู่ระบบ — ลองใช้ปุ่มแทรก Login form';
}
init();
</script>
`;

export const STARTER_MINIAPP_HTML = `<style>
  .shop{font-family:system-ui,sans-serif;padding:16px;max-width:880px;margin:0 auto;color:#223}
  .shop input{padding:8px;border:1px solid #bbb;border-radius:8px;min-width:0}
  .shop button{padding:8px 14px;border:0;border-radius:8px;background:#2f7a5c;color:#fff;cursor:pointer}
  .shop button.secondary{background:#eee;color:#223}
  .shop .card{display:flex;justify-content:space-between;align-items:center;gap:8px;border:1px solid #ddd;border-radius:10px;padding:10px 12px;margin:6px 0;background:#fff}
  .shop .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  @media (max-width:560px){ .shop{padding:12px} .shop input{flex:1} }
</style>
<div class="shop">
  <header style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">
    <h1 style="font-size:20px;margin:0">📚 ร้านหนังสือของเรา</h1>
    <span id="userbar">👋 ผู้เยี่ยมชม</span>
  </header>

  <section id="authBox">
    <div class="row">
      <input id="email" type="email" placeholder="อีเมล">
      <input id="pw" type="password" placeholder="รหัสผ่าน">
      <button id="loginBtn">เข้าสู่ระบบ</button>
      <button id="toggleReg" class="secondary">สมัครสมาชิก</button>
    </div>
    <div id="regBox" class="row" style="display:none;margin-top:8px">
      <input id="regName" type="text" placeholder="ชื่อ">
      <input id="regEmail" type="email" placeholder="อีเมลใหม่">
      <input id="regPw" type="password" placeholder="รหัสผ่านใหม่">
      <button id="regBtn">สร้างบัญชี</button>
    </div>
    <p id="authErr" style="color:#c00;min-height:18px"></p>
    <p style="color:#667;font-size:13px">ทดลอง: alice@coursehub.dev / alice12345 (user) · root@coursehub.dev / root12345 (admin)</p>
  </section>

  <section id="appBox" style="display:none">
    <div id="adminBox" class="row" style="display:none;border:1px dashed #2f7a5c;border-radius:10px;padding:10px;margin-bottom:12px">
      <strong>เฉพาะแอดมิน:</strong>
      <input id="newTitle" type="text" placeholder="ชื่อหนังสือ">
      <input id="newPrice" type="number" placeholder="ราคา">
      <button id="addBtn">เพิ่มหนังสือ</button>
    </div>
    <div id="grid"></div>
    <button id="logoutBtn" class="secondary" style="margin-top:12px">ออกจากระบบ</button>
  </section>
</div>
<script>
function esc(s){ return String(s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
async function loadBooks(user){
  const res = await App.get('/courses?limit=100');
  const books = (res && res.data) || [];
  const grid = document.getElementById('grid');
  grid.innerHTML = books.map(function(b){
    const del = user.role === 'admin' ? ' <button data-del="' + b.id + '" class="secondary">ลบ</button>' : '';
    return '<div class="card"><span><b>' + esc(b.title || '') + '</b></span><span>' + (b.price != null ? b.price : '') + ' บาท' + del + '</span></div>';
  }).join('') || '<p>ยังไม่มีหนังสือ</p>';
  grid.querySelectorAll('[data-del]').forEach(function(btn){
    btn.onclick = async function(){ await App.del('/courses/' + btn.getAttribute('data-del')); loadBooks(user); };
  });
}
async function render(){
  const user = await App.me();
  document.getElementById('authBox').style.display = user ? 'none' : 'block';
  document.getElementById('appBox').style.display = user ? 'block' : 'none';
  document.getElementById('adminBox').style.display = (user && user.role === 'admin') ? 'flex' : 'none';
  document.getElementById('userbar').textContent = user ? ('👋 ' + user.name + ' (' + user.role + ')') : '👋 ผู้เยี่ยมชม';
  if (user) loadBooks(user);
}
function showErr(e){ document.getElementById('authErr').textContent = e && e.message ? e.message : String(e); }
document.getElementById('loginBtn').onclick = async function(){
  try { await App.login(document.getElementById('email').value, document.getElementById('pw').value); document.getElementById('authErr').textContent=''; render(); }
  catch(e){ showErr(e); }
};
document.getElementById('toggleReg').onclick = function(){
  const b = document.getElementById('regBox');
  b.style.display = b.style.display === 'none' ? 'flex' : 'none';
};
document.getElementById('regBtn').onclick = async function(){
  try {
    await App.register({ email: document.getElementById('regEmail').value, password: document.getElementById('regPw').value });
    await App.login(document.getElementById('regEmail').value, document.getElementById('regPw').value);
    render();
  } catch(e){ showErr(e); }
};
document.getElementById('addBtn').onclick = async function(){
  const user = await App.me();
  await App.post('/courses', { title: document.getElementById('newTitle').value, price: Number(document.getElementById('newPrice').value || 0), status: 'draft', owner_id: user.id });
  loadBooks(user);
};
document.getElementById('logoutBtn').onclick = async function(){ await App.logout(); render(); };
render();
</script>
`;

export const MINIAPP_SNIPPET_LOGIN = `
<!-- snippet: login form -->
<section id="authBox">
  <input id="login-email" type="email" placeholder="อีเมล">
  <input id="login-password" type="password" placeholder="รหัสผ่าน">
  <button id="login-btn">เข้าสู่ระบบ</button>
  <p id="login-err" style="color:#c00"></p>
</section>
<script>
document.getElementById('login-btn').onclick = async function () {
  try {
    const session = await App.login(
      document.getElementById('login-email').value,
      document.getElementById('login-password').value,
    );
    document.getElementById('login-err').textContent = 'สวัสดี ' + session.user.name;
  } catch (e) {
    document.getElementById('login-err').textContent = e.message;
  }
};
</script>
`;

export const MINIAPP_SNIPPET_REGISTER = `
<!-- snippet: register form -->
<section>
  <input id="reg-email" type="email" placeholder="อีเมลใหม่">
  <input id="reg-password" type="password" placeholder="รหัสผ่าน (8 ตัวขึ้นไป)">
  <button id="reg-btn">สมัครสมาชิก</button>
  <p id="reg-msg"></p>
</section>
<script>
document.getElementById('reg-btn').onclick = async function () {
  const msg = document.getElementById('reg-msg');
  try {
    await App.register({
      email: document.getElementById('reg-email').value,
      password: document.getElementById('reg-password').value,
    });
    msg.textContent = 'สมัครสำเร็จ ล็อกอินต่อได้เลย';
  } catch (e) {
    msg.textContent = e.message;
  }
};
</script>
`;

export const MINIAPP_SNIPPET_CRUD = `
<!-- snippet: CRUD list (เปลี่ยน path ให้ตรงตารางที่ต้องการ) -->
<div id="crud-grid"></div>
<script>
async function loadCrudList() {
  const res = await App.get('/courses?limit=100');
  const rows = (res && res.data) || [];
  document.getElementById('crud-grid').innerHTML = rows.map(function (r) {
    return '<div>' + (r.title || r.name || r.id) + ' — ' + (r.price != null ? r.price + ' บาท' : '')
      + ' <button data-edit="' + r.id + '">แก้ไข</button>'
      + ' <button data-del="' + r.id + '">ลบ</button></div>';
  }).join('') || '<p>ไม่มีข้อมูล</p>';
}
loadCrudList();
</script>
`;

export const MINIAPP_SNIPPET_ROLE = `
<!-- snippet: role gate (แสดงส่วนต่าง ๆ ตามสิทธิ์) -->
<div id="role-admin" style="display:none">ส่วนของแอดมิน: จัดการได้ทุกอย่าง</div>
<div id="role-user" style="display:none">ส่วนของผู้ใช้: เห็นข้อมูลของตัวเอง</div>
<div id="role-guest" style="display:none">กรุณาเข้าสู่ระบบก่อน</div>
<script>
async function renderByRole() {
  const user = await App.me();
  document.getElementById('role-admin').style.display = user && user.role === 'admin' ? 'block' : 'none';
  document.getElementById('role-user').style.display = user && user.role !== 'admin' ? 'block' : 'none';
  document.getElementById('role-guest').style.display = user ? 'none' : 'block';
}
renderByRole();
</script>
`;
