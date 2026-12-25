'use strict';
/* 虫运放行台 · 极简三端专属门户
 * 1. 🌿 客户站 (customer, 森林绿) — 所有客户统一在此下单（下拉选对接代理）、传售后图、查进度与寄回退货
 * 2. 👑 代理站 (agent, 曜石黑金) — 单一代理工作站，各自严格只看自己的客户，负责核价、初审售后与放行顺丰发货
 * 3. 👁️ 老板观察台 (boss, 极夜深蓝) — 纯全景观察监控，全程看见客户与代理每一步过程与价格，不做发货
 */
(function () {
  const BOSS_TOKEN_KEY = 'beetle-hub-boss-token';
  const AGENT_TOKEN_KEY = 'beetle-hub-agent-token';
  const MY_TICKETS_KEY = 'beetle-hub-my-tickets';

  const ISSUE_OPTS = {
    dead: '开箱死亡',
    weak: '虚弱/受伤/残肢',
    wrong: '货不对版/规格不符',
    return: '申请退货退款',
    other: '其他问题',
  };
  const WANT_OPTS = {
    return_refund: '退货退款',
    swap: '换一只重发',
    refund: '全额退款',
    part: '部分赔付',
  };

  const P = {
    locked: false,
    flash: null,
    lightboxUrl: '',
    loading: false,
    uploading: false,

    // 统一客户站（供所有客户共用，下单时从下拉选对接代理）
    publicAgents: [],
    custTab: 'order', // order | after | track
    custOrder: { stage: '成虫', sex: '', toCity: '', agentCode: '' },
    custAfter: {
      ticketId: '',
      accessToken: '',
      phone4: '',
      agentCode: '',
      species: '',
      receiverName: '',
      receiverPhone: '',
      trackingNo: '',
      claimIssue: 'return',
      claimWant: 'return_refund',
      claimHours: '1',
      claimChecks: { video: true, whole: true, code: true },
      claimNote: '',
      photos: [],
    },
    custTrackQuery: { id: '', phone4: '', k: '' },
    custTicket: null,
    custReturnCarrier: '顺丰速运',
    custReturnNo: '',

    // 统一代理工作站（严格只看自己名下的客户）
    agentToken: localStorage.getItem(AGENT_TOKEN_KEY) || localStorage.getItem('beetle-hub-agent1-token') || '',
    agentInfo: null,
    agentTab: 'list', // list | create
    agentStatusFilter: '',
    agentSummary: null,
    agentTickets: [],
    agentDetail: null,
    agentCreate: { stage: '成虫', transitDays: '1' },
    agentActionPhotos: [],
    agentLoginCode: '',
    agentLoginPass: '',
    agentLoginErr: '',

    // 老板观察台（纯观察与把关，无发货）
    bossToken: localStorage.getItem(BOSS_TOKEN_KEY) || '',
    bossTab: 'orders', // orders | agents | settings
    bossOverview: null,
    bossTickets: [],
    bossStatusFilter: '',
    bossAgentFilter: '',
    bossSearch: '',
    bossDetail: null,
    bossDefaultReturnAddr: '',
    bossLoginErr: '',
    _bPin: '',
  };

  /* ---------- 基础工具 ---------- */
  const fmtTime = (iso) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${mm}-${dd} ${hh}:${mi}`;
    } catch {
      return String(iso);
    }
  };

  const fmtMoney = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? `¥${Number(v)}` : '待定');

  function setFlash(type, text) {
    P.flash = text ? { type, text } : null;
  }

  function loadMyTickets() {
    try {
      const a = JSON.parse(localStorage.getItem(MY_TICKETS_KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch {
      return [];
    }
  }

  function rememberMyTicket(t) {
    if (!t?.id || !t?.accessToken) return;
    const list = loadMyTickets().filter((x) => x.id !== t.id);
    list.unshift({
      id: t.id,
      accessToken: t.accessToken,
      species: t.species || '未填品种',
      statusLabel: t.statusLabel || t.status || '',
      at: new Date().toLocaleDateString('zh-CN'),
    });
    try {
      localStorage.setItem(MY_TICKETS_KEY, JSON.stringify(list.slice(0, 15)));
    } catch {}
  }

  async function api(path, { method = 'GET', body, token } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try {
      data = await r.json();
    } catch {}
    if (!r.ok) {
      if (r.status === 401 && token) {
        if (token === P.bossToken) { P.bossToken = ''; localStorage.removeItem(BOSS_TOKEN_KEY); }
        if (token === P.agentToken) { P.agentToken = ''; P.agentInfo = null; localStorage.removeItem(AGENT_TOKEN_KEY); localStorage.removeItem('beetle-hub-agent1-token'); }
      }
      throw new Error(data.error || `请求失败 (${r.status})`);
    }
    return data;
  }

  async function compressImageToDataUrl(file, maxEdge = 1400, quality = 0.78) {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('图片读取失败'));
        el.src = imgUrl;
      });
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (Math.max(w, h) > maxEdge) {
        const ratio = maxEdge / Math.max(w, h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', quality);
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  }

  async function uploadPhotos(files, targetArr, ticketId = 'pending') {
    const arr = Array.from(files || []).slice(0, 6 - targetArr.length);
    if (!arr.length) return;
    P.uploading = true;
    setFlash('info', `正在压缩并上传 ${arr.length} 张照片...`);
    renderPortal();
    let okCount = 0;
    try {
      for (const file of arr) {
        const dataUrl = await compressImageToDataUrl(file);
        const res = await api('/api/media/upload', {
          method: 'POST',
          body: { dataUrl, filename: file.name || 'evidence.jpg', ticketId },
        });
        targetArr.push({ key: res.key, name: res.name, url: res.previewUrl });
        okCount++;
      }
      setFlash('ok', `已成功上传 ${okCount} 张证据照片`);
    } catch (e) {
      setFlash('err', '照片上传失败：' + e.message);
    } finally {
      P.uploading = false;
      renderPortal();
    }
  }

  const cityOptions = (v) =>
    `<option value="">请选择城市</option>` +
    Object.keys(CITY)
      .map((c) => `<option value="${esc(c)}"${c === v ? ' selected' : ''}>${esc(c)}</option>`)
      .join('');

  const agentSelectOptions = (v) =>
    `<option value="">官方直营 / 暂不指定</option>` +
    (P.publicAgents || [])
      .map((a) => `<option value="${esc(a.code)}"${a.code === v ? ' selected' : ''}>${esc(a.publicLabel)}（${esc(a.code)}）</option>`)
      .join('');

  const speciesDatalist = () => `<datalist id="portal-species-list">${SPECIES.map((s) => `<option value="${esc(s[0])}">`).join('')}</datalist>`;

  function statusBadge(status, label) {
    return `<span class="badge b-${esc(status)}">${esc(label || status)}</span>`;
  }

  function roleBadgeHtml(role, name) {
    const tag = role === 'customer' ? '客户' : role === 'agent' ? '代理' : role === 'boss' ? '老板' : '系统';
    return `<span class="tl-role r-${esc(role)}">${tag}</span> <b>${esc(name || tag)}</b>`;
  }

  function renderTimeline(events, showVisibility) {
    if (!events || !events.length) return '<p class="hint">暂无过程记录</p>';
    const visText = { public: '客户可见', internal: '代理与老板', boss_only: '仅老板可见' };
    return `<div class="timeline">${events
      .map((ev) => {
        const d = ev.detail || {};
        const bits = [];
        if (ev.note) bits.push(esc(ev.note));
        else {
          if (d.publicNote && d.publicNote !== d.note) bits.push(`对外说明：${esc(d.publicNote)}`);
          if (d.note) bits.push(`备注：${esc(d.note)}`);
        }
        if (d.retailPrice != null) bits.push(`对客零售价：<b>¥${esc(d.retailPrice)}</b>`);
        if (d.buyPrice != null) bits.push(`代理结算价：<b>¥${esc(d.buyPrice)}</b>`);
        if (d.bossCostPrice != null) bits.push(`老板底价：<b>¥${esc(d.bossCostPrice)}</b>`);
        if (d.customerRefundAmount != null) bits.push(`对客退款/赔付：<b>¥${esc(d.customerRefundAmount)}</b>`);
        if (d.bossRefundAmount != null) bits.push(`老板结算退款：<b>¥${esc(d.bossRefundAmount)}</b>`);
        if (d.trackingNo) bits.push(`发货单号：<b>${esc(d.trackingNo)}</b>`);
        if (d.returnTrackingNo) bits.push(`退回单号：<b>${esc(d.returnTrackingNo)}</b>`);
        if (d.returnAddressText) bits.push(`退回地址：${esc(d.returnAddressText)}`);
        if (d.photoCount) bits.push(`附带照片 ${esc(d.photoCount)} 张`);
        return `<div class="tl-item">
          <span class="tl-dot r-${esc(ev.actorRole)}"></span>
          <div class="tl-head">
            ${roleBadgeHtml(ev.actorRole, ev.actorName)}
            <span>${esc(ev.action)}</span>
            ${showVisibility && ev.visibility ? `<span class="tl-vis">${visText[ev.visibility] || ev.visibility}</span>` : ''}
            <span class="tl-time">${esc(fmtTime(ev.createdAt))}</span>
          </div>
          ${bits.length ? `<div class="tl-body">${bits.join(' &nbsp;|&nbsp; ')}</div>` : ''}
        </div>`;
      })
      .join('')}</div>`;
  }

  function renderPhotoWall(photos, editableGroup) {
    if (!photos || !photos.length) return '<p class="hint">暂无照片证据</p>';
    return `<div class="photo-grid">${photos
      .map(
        (p, idx) => `<div class="photo-item">
          <img src="${esc(p.url)}" alt="${esc(p.name || '证据照片')}" data-zoom="${esc(p.url)}">
          ${editableGroup ? `<button class="photo-del" type="button" data-del-photo="${editableGroup}:${idx}" title="移除">×</button>` : ''}
          ${p.uploadedBy ? `<div class="photo-cap">${esc(p.uploadedBy)}</div>` : ''}
        </div>`
      )
      .join('')}</div>`;
  }

  /* ---------- 顶部栏与整站主题同步 ---------- */
  const SITE_META = {
    customer: { brand: '🌿 虫运客户服务中心', pill: '统一客户下单/售后站', title: '客户自助服务站 · 虫运放行台' },
    agent: { brand: '👑 代理工作站', pill: '只看本人客户 · 核价 · 发货', title: '代理工作站 · 虫运放行台' },
    boss: { brand: '👁️ 老板全景观察台', pill: '纯观察监控 · 无发货', title: '老板全景观察台 · 虫运放行台' },
    workbench: { brand: '📦 代理 · 放行发货台', pill: '天气放行 · 顺丰寄件', title: '放行发货台 · 虫运放行台' },
  };

  function syncHeader() {
    const role = window.APP_ROLE || 'boss';
    document.body.dataset.theme = role;
    const meta = SITE_META[role] || SITE_META.boss;
    document.title = meta.title;

    const roleBar = $('#role-bar');
    const subnav = $('#subnav');
    const brand = $('#brand-title');
    if (!roleBar || !subnav || !brand) return;

    brand.innerHTML = `${esc(meta.brand)} <span class="site-pill">${esc(meta.pill)}</span>`;

    if (P.locked) {
      roleBar.style.display = 'none';
      if (role === 'customer') {
        subnav.innerHTML = `<button class="ghost-link" id="unlock-roles" type="button">内部入口</button>`;
        return;
      }
    } else {
      roleBar.style.display = 'flex';
      roleBar.querySelectorAll('button[data-role]').forEach((btn) => {
        if (btn.dataset.role === role || (role === 'workbench' && btn.dataset.role === 'agent')) {
          btn.setAttribute('aria-current', 'page');
        } else {
          btn.removeAttribute('aria-current');
        }
      });
    }

    if (role === 'customer') {
      subnav.innerHTML = `
        <button data-ctab="order"${P.custTab === 'order' ? ' aria-current="step"' : ''}>提购虫需求</button>
        <button data-ctab="after"${P.custTab === 'after' ? ' aria-current="step"' : ''}>售后/退货</button>
        <button data-ctab="track"${P.custTab === 'track' ? ' aria-current="step"' : ''}>查进度</button>`;
    } else if (role === 'agent') {
      subnav.innerHTML = P.agentToken
        ? `<button data-atab="list"${P.agentTab === 'list' ? ' aria-current="step"' : ''}>我的客户单</button>
           <button data-atab="create"${P.agentTab === 'create' ? ' aria-current="step"' : ''}>代客录单</button>
           <button id="agent-open-workbench">放行发货台</button>
           <button id="agent-refresh">刷新</button>
           <button id="agent-logout">退出</button>`
        : (P.locked ? `<button class="ghost-link" id="unlock-roles" type="button">切换门户</button>` : '');
    } else if (role === 'boss') {
      subnav.innerHTML = P.bossToken
        ? `<button data-btab="orders"${P.bossTab === 'orders' ? ' aria-current="step"' : ''}>全景订单观察</button>
           <button data-btab="agents"${P.bossTab === 'agents' ? ' aria-current="step"' : ''}>代理与对账</button>
           <button data-btab="settings"${P.bossTab === 'settings' ? ' aria-current="step"' : ''}>退货仓与密码</button>
           <button id="boss-refresh">刷新</button>
           <button id="boss-logout">退出</button>`
        : (P.locked ? `<button class="ghost-link" id="unlock-roles" type="button">切换门户</button>` : '');
    }
  }

  /* =====================================================================
   * 网站 1：🌿 统一客户站（所有客户都在这同一个网站下单、售后、查进度）
   * ===================================================================== */
  function renderCustomerView() {
    const flash = P.flash ? `<div class="alert ${P.flash.type}">${esc(P.flash.text)}</div>` : '';

    let body = '';
    if (P.custTab === 'order') {
      const o = P.custOrder;
      body = `<div class="card">
        <h2>① 提交您的购虫需求</h2>
        <p class="hint">填写想要的品种、选择为您服务的对接代理，并填好收件地址，提交后自动生成专属追踪单号。</p>
        <div class="smart-bar">
          <input id="c-smart-addr" placeholder="一键粘贴您的收件人+手机号+详细地址，点右侧自动拆分">
          <button class="line sm" id="c-fill-addr" type="button">智能拆分</button>
        </div>
        <div class="fields">
          <label class="field"><span>对接代理 / 客服</span><select data-co="agentCode">${agentSelectOptions(o.agentCode || '')}</select></label>
          <label class="field"><span>想要的品种 *</span><input data-co="species" list="portal-species-list" value="${esc(o.species || '')}" placeholder="例如：中华大锹、扁锹、长戟大兜虫"></label>
          <label class="field"><span>虫态</span><select data-co="stage">${['成虫', '幼虫', '蛹'].map((x) => `<option${x === (o.stage || '成虫') ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>公母</span><select data-co="sex"><option value="">不限/待定</option>${['公', '母', '一对'].map((x) => `<option${x === o.sex ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>期望尺寸 (mm)</span><input data-co="sizeMm" value="${esc(o.sizeMm || '')}" placeholder="例如：75+ 或 78"></label>
          <label class="field"><span>心理预算 (元)</span><input type="number" data-co="customerBudget" value="${esc(o.customerBudget || '')}" placeholder="选填，如 500"></label>
          <label class="field"><span>收货城市</span><select data-co="toCity">${cityOptions(o.toCity || '')}</select></label>
          <label class="field"><span>收件人姓名 *</span><input data-co="receiverName" value="${esc(o.receiverName || '')}" placeholder="姓名或称呼"></label>
          <label class="field"><span>收件人手机号 *</span><input data-co="receiverPhone" value="${esc(o.receiverPhone || '')}" placeholder="用于查单校验及顺丰收件"></label>
        </div>
        <label class="field"><span>详细收货地址</span><input data-co="receiverAddress" value="${esc(o.receiverAddress || '')}" placeholder="省市区街道门牌号"></label>
        <label class="field"><span>特殊要求 / 备注</span><textarea data-co="customerNote" style="height:82px" placeholder="例如：周末不在家请周一发、要活力好的、血统要求等">${esc(o.customerNote || '')}</textarea></label>
        <div class="row">
          <button class="go" id="c-submit-order" type="button"${P.loading ? ' disabled' : ''}>${P.loading ? '提交中...' : '提交购虫需求'}</button>
        </div>
      </div>`;
    } else if (P.custTab === 'after') {
      const a = P.custAfter;
      body = `<div class="card">
        <h2>② 申请售后 / 退货（上传照片证据）</h2>
        <p class="hint">填写单号 + 手机号后 4 位即可快速关联原单；若为旧线下单，可在下方展开补填对接代理与收件信息。</p>
        <div class="fields">
          <label class="field"><span>虫号 / 单号 *</span><input data-ca="ticketId" value="${esc(a.ticketId || '')}" placeholder="如 BT261225-XXXX 或箱上虫号"></label>
          <label class="field"><span>下单手机号后 4 位 *</span><input data-ca="phone4" maxlength="4" value="${esc(a.phone4 || '')}" placeholder="如 0000（扫码直达可不填）"></label>
          <label class="field"><span>签收后几小时反馈</span><input type="number" step="0.5" min="0" data-ca="claimHours" value="${esc(a.claimHours || '')}" placeholder="如 1.5"></label>
        </div>
        <p class="q"><b>遇到什么情况？</b></p>
        <div class="seg">${Object.entries(ISSUE_OPTS).map(([k, t]) => `<button type="button" data-ca-pick="claimIssue:${k}" aria-pressed="${a.claimIssue === k}">${t}</button>`).join('')}</div>
        <p class="q"><b>希望怎么处理？</b></p>
        <div class="seg">${Object.entries(WANT_OPTS).map(([k, t]) => `<button type="button" data-ca-pick="claimWant:${k}" aria-pressed="${a.claimWant === k}">${t}</button>`).join('')}</div>
        <p class="q"><b>活体售后证据自查（签收 2 小时内有效）</b></p>
        <label class="tick"><input type="checkbox" data-ca-chk="video"${a.claimChecks.video ? ' checked' : ''}><span>已拍摄开箱视频（大视频请同步发微信给对接客服）</span></label>
        <label class="tick"><input type="checkbox" data-ca-chk="whole"${a.claimChecks.whole ? ' checked' : ''}><span>从未拆封开始连续拍摄，中间无剪辑中断</span></label>
        <label class="tick"><input type="checkbox" data-ca-chk="code"${a.claimChecks.code ? ' checked' : ''}><span>快递面单与箱内虫号清晰入镜</span></label>
        <label class="field" style="margin-top:10px"><span>情况说明</span><textarea data-ca="claimNote" style="height:86px" placeholder="简述虫体状况或退货原因">${esc(a.claimNote || '')}</textarea></label>
        <div class="field">
          <span>上传照片证据（最多 6 张，自动压缩秒传：面单、虫号、虫体特写）</span>
          <input type="file" id="c-photo-input" accept="image/*" multiple${P.uploading ? ' disabled' : ''}>
        </div>
        ${renderPhotoWall(a.photos, 'custAfter')}
        <details style="margin:10px 0"><summary>如果是旧线下订单（未在本站下过单），点此补填对接代理与收件信息</summary>
          <div class="fields" style="margin-top:8px">
            <label class="field"><span>对接代理 / 客服</span><select data-ca="agentCode">${agentSelectOptions(a.agentCode || '')}</select></label>
            <label class="field"><span>品种</span><input data-ca="species" list="portal-species-list" value="${esc(a.species || '')}" placeholder="例如：中华大锹"></label>
            <label class="field"><span>收件人姓名</span><input data-ca="receiverName" value="${esc(a.receiverName || '')}"></label>
            <label class="field"><span>完整手机号</span><input data-ca="receiverPhone" value="${esc(a.receiverPhone || '')}"></label>
            <label class="field"><span>原快递单号</span><input data-ca="trackingNo" value="${esc(a.trackingNo || '')}"></label>
          </div>
        </details>
        <div class="row">
          <button class="go" id="c-submit-after" type="button"${P.loading || P.uploading ? ' disabled' : ''}>${P.loading ? '提交中...' : '提交售后 / 退货申请'}</button>
        </div>
      </div>`;
    } else {
      const recent = loadMyTickets();
      const t = P.custTicket;
      const outTrackUrl = t?.trackingNo ? trackLink(t.carrier, t.trackingNo) : '';
      const retTrackUrl = t?.returnTrackingNo ? trackLink(t.returnCarrier, t.returnTrackingNo) : '';
      const shareUrl = t ? `${location.origin}/?role=customer&id=${encodeURIComponent(t.id)}&k=${encodeURIComponent(t.accessToken)}` : '';

      body = `<div class="card" style="margin-bottom:16px">
        <h2>③ 查询订单进度 / 回填顺丰退货单号</h2>
        <div class="filter-bar" style="margin-bottom:8px">
          <input id="c-q-id" value="${esc(P.custTrackQuery.id)}" placeholder="输入单号/虫号（如 BT261225-...）" style="flex:1;min-width:200px">
          <input id="c-q-phone4" maxlength="4" value="${esc(P.custTrackQuery.phone4)}" placeholder="下单手机后4位" style="width:150px">
          <button class="go sm" id="c-lookup-btn" type="button"${P.loading ? ' disabled' : ''}>查询进度</button>
        </div>
        ${recent.length ? `<div class="chain-pills" style="margin-top:10px"><span class="hint" style="margin:0">本机最近记录：</span>${recent.map((r) => `<button type="button" class="chain-pill" data-open-recent="${esc(r.id)}|${esc(r.accessToken)}">${esc(r.id)} · ${esc(r.species)}</button>`).join('')}</div>` : ''}
      </div>`;

      if (t) {
        body += `<div class="card">
          <div class="t-top">
            <div><span class="t-id">${esc(t.id)}</span> &nbsp; ${statusBadge(t.status, t.statusLabel)}</div>
            <div class="row" style="margin:0">
              <button class="line sm" data-pcopy="${esc(shareUrl)}" type="button">复制本单查询链接</button>
              <button class="line sm" id="c-refresh-ticket" type="button">刷新状态</button>
              <button class="warn-btn sm" id="c-go-after" type="button">发起售后 / 补照片</button>
            </div>
          </div>
          <div class="meta-row">
            <span>品种：<b>${esc(t.species)}</b> ${esc([t.sex, t.stage, t.sizeMm && t.sizeMm + 'mm'].filter(Boolean).join(' '))}</span>
            <span>对接客服：<b>${esc(t.serviceDesk)}</b></span>
            <span>成交价：<b>${t.retailPrice != null ? '¥' + t.retailPrice : t.customerBudget != null ? '预算 ¥' + t.customerBudget : '待确认'}</b></span>
            ${t.toCity ? `<span>路线：<b>${esc(t.fromCity || '仓库')} → ${esc(t.toCity)}</b></span>` : ''}
          </div>
          ${t.trackingNo ? `<div class="alert ok" style="margin-top:12px">包裹已发出：<b>${esc(t.carrier || '顺丰速运')} ${esc(t.trackingNo)}</b> <a class="line sm" style="margin-left:10px" href="${esc(outTrackUrl)}" target="_blank" rel="noopener">查顺丰实时物流 ↗</a></div>` : ''}
          ${t.resolutionNote ? `<div class="alert info"><b>最新处理结论：</b>${esc(t.resolutionNote)}${t.customerRefundAmount != null ? `（核定金额：<b>¥${esc(t.customerRefundAmount)}</b>）` : ''}</div>` : ''}
          ${t.status === 'return_approved' && t.returnAddressText ? `<div class="alert warn">
            <p style="margin-bottom:8px"><b>已同意退货！请按下方仓库地址寄回，并回填顺丰退回单号：</b></p>
            <p style="background:#fff;padding:10px 12px;border-radius:10px;border:1px solid #ecd68a;margin-bottom:10px"><b>退回地址：</b>${esc(t.returnAddressText)}</p>
            <div class="row" style="margin:0 0 12px">
              <button class="go sm" id="c-jump-sf-return" data-addr="${esc(t.returnAddressText)}" type="button">复制退回地址并去顺丰寄件 ↗</button>
            </div>
            <div class="filter-bar" style="margin:0">
              <select id="c-ret-carrier" style="width:140px">${CARRIERS.map((c) => `<option${c.name === P.custReturnCarrier ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
              <input id="c-ret-no" value="${esc(P.custReturnNo)}" placeholder="寄出后填入退回顺丰单号" style="flex:1;min-width:190px">
              <button class="ok-btn sm" id="c-submit-ret-track" type="button">提交退回单号</button>
            </div>
          </div>` : ''}
          ${t.returnTrackingNo ? `<div class="alert info">退货包裹在途：<b>${esc(t.returnCarrier)} ${esc(t.returnTrackingNo)}</b> <a class="line sm" style="margin-left:10px" href="${esc(retTrackUrl)}" target="_blank" rel="noopener">查退回物流 ↗</a></div>` : ''}
          ${t.claimPhotos?.length ? `<h3 style="margin-top:16px">已提交的证据照片</h3>${renderPhotoWall(t.claimPhotos, null)}` : ''}
          <h3 style="margin-top:18px">进度追踪</h3>
          ${renderTimeline(t.events, false)}
        </div>`;
      }
    }

    return `<div class="portal-bg"><section class="wrap">
      ${speciesDatalist()}
      <div class="hero-banner">
        <div>
          <span class="hero-tag">🌿 统一客户服务站 · 森林绿买家通道</span>
          <h1>买虫下单 · 售后传图 · 物流追踪</h1>
          <p>所有客户统一在此下单与售后，免注册登录；下单时选好对接代理即可精准跟进。</p>
        </div>
        <div class="tabs" style="margin:0">
          <button data-ctab="order" aria-selected="${P.custTab === 'order'}">1. 提购虫需求</button>
          <button data-ctab="after" aria-selected="${P.custTab === 'after'}">2. 售后/退货传图</button>
          <button data-ctab="track" aria-selected="${P.custTab === 'track'}">3. 查进度/填退单</button>
        </div>
      </div>
      ${flash}
      ${body}
    </section></div>`;
  }

  /* =====================================================================
   * 网站 2：👑 代理工作站（曜石黑金主题 — 只负责自己的客户：核价、初审售后、放行发货）
   * ===================================================================== */
  function renderAgentView() {
    const flash = P.flash ? `<div class="alert ${P.flash.type}">${esc(P.flash.text)}</div>` : '';

    if (!P.agentToken) {
      return `<div class="portal-bg"><section class="wrap">
        <div class="hero-banner">
          <div>
            <span class="hero-tag">👑 代理工作站 · 曜石黑金专属</span>
            <h1>只管自己的客户 · 接单、初审与顺丰发货</h1>
            <p>每位代理登录后仅可见自己名下的客户订单与售后凭证，代理之间数据完全隔离。</p>
          </div>
        </div>
        <div class="card login-box">
          <h2>👑 代理登录</h2>
          <p class="hint">输入老板分配的代理编号与登录口令。</p>
          ${P.agentLoginErr ? `<div class="alert err">${esc(P.agentLoginErr)}</div>` : ''}
          <label class="field"><span>代理编号</span><input id="a-login-code" value="${esc(P.agentLoginCode)}" placeholder="例如：A01"></label>
          <label class="field"><span>登录口令</span><input id="a-login-pass" type="password" value="${esc(P.agentLoginPass)}" placeholder="请输入登录口令"></label>
          <div class="row"><button class="go" id="a-login-btn" type="button"${P.loading ? ' disabled' : ''}>${P.loading ? '登录中...' : '登录代理工作站'}</button></div>
        </div>
      </section></div>`;
    }

    const me = P.agentInfo || { code: '', name: '代理' };
    const sum = P.agentSummary || { total: 0, myTurn: 0, afterSales: 0, shipped: 0, retailTotal: 0, estimatedProfit: 0 };

    if (P.agentDetail) {
      const t = P.agentDetail;
      const outUrl = t.trackingNo ? trackLink(t.carrier, t.trackingNo) : '';
      const retUrl = t.returnTrackingNo ? trackLink(t.returnCarrier, t.returnTrackingNo) : '';
      const custTrackUrl = `${location.origin}/?role=customer&id=${encodeURIComponent(t.id)}&k=${encodeURIComponent(t.accessToken)}`;
      const isAfter = ['after_sales_open', 'after_sales_escalated', 'return_approved', 'return_in_transit', 'swap_approved', 'refund_pending'].includes(t.status) || Boolean(t.claimIssue);
      const clientReply = `您好，单号 ${t.id}（${t.species}）最新状态：${t.statusLabel}。${t.resolutionNote ? t.resolutionNote + '。' : ''}${t.customerRefundAmount != null ? `核定金额 ¥${t.customerRefundAmount}。` : ''}${t.returnAddressText ? `退货地址：${t.returnAddressText}。` : ''}点此实时查看进度与物流：${custTrackUrl}`;
      const myQ = t.myQuote || {};
      const profit = t.retailPrice != null && myQ.buyPrice != null ? Math.round((t.retailPrice - myQ.buyPrice) * 100) / 100 : null;

      return `<div class="portal-bg"><section class="wrap">
        <div class="row" style="margin-top:0">
          <button class="line sm" id="a-back-list" type="button">← 返回我的客户单</button>
          <button class="ok-btn sm" id="agent-load-workbench" type="button">📦 去放行台查天气并顺丰发货 →</button>
          <button class="line sm" data-pcopy="${esc(clientReply)}" type="button">复制脱敏进度发客户</button>
          <button class="line sm" id="a-reload-detail" type="button">刷新</button>
        </div>
        ${flash}
        <div class="split-grid">
          <div>
            <div class="card" style="margin-bottom:16px">
              <div class="t-top">
                <div><span class="t-id">${esc(t.id)}</span> &nbsp; ${statusBadge(t.status, t.statusLabel)}</div>
                <span class="chain-pill${t.isMyTurn ? ' cur' : ''}">${t.isMyTurn ? '待我跟进' : '已同步老板观察台'}</span>
              </div>
              <div class="meta-row">
                <span>品种：<b>${esc(t.species)}</b> ${esc([t.sex, t.stage, t.sizeMm && t.sizeMm + 'mm'].filter(Boolean).join(' '))}</span>
                <span>路线：<b>${esc(t.fromCity || '仓库')} → ${esc(t.toCity || '待补')}</b></span>
              </div>
              <div class="meta-row">
                <span>收件人：<b>${esc(t.receiverName)}</b> ${esc(t.receiverPhone)}</span>
                <span>地址：${esc(t.receiverAddress || '未填')}</span>
              </div>
              ${t.customerNote ? `<div class="alert info"><b>客户备注：</b>${esc(t.customerNote)}</div>` : ''}
              <div class="price-grid">
                <div class="price-box"><small>客户预算</small><b>${fmtMoney(t.customerBudget)}</b></div>
                <div class="price-box"><small>对客零售价</small><b>${fmtMoney(t.retailPrice)}</b></div>
                <div class="price-box"><small>代理结算价</small><b>${fmtMoney(myQ.buyPrice)}</b></div>
                <div class="price-box"><small>预估本单收益</small><b>${profit != null ? '¥' + profit : '待填价'}</b></div>
              </div>
              ${t.upstreamRefundAmount != null ? `<div class="alert info">老板核定对代理结算退款：<b>¥${esc(t.upstreamRefundAmount)}</b>（客户不可见）</div>` : ''}
              ${t.trackingNo ? `<p class="hint" style="margin-top:10px">发货物流：<b>${esc(t.carrier)} ${esc(t.trackingNo)}</b> <a href="${esc(outUrl)}" target="_blank" rel="noopener" style="color:var(--deep);margin-left:6px">查实时物流 ↗</a></p>` : ''}
              ${t.returnTrackingNo ? `<p class="hint">客户退回物流：<b>${esc(t.returnCarrier)} ${esc(t.returnTrackingNo)}</b> <a href="${esc(retUrl)}" target="_blank" rel="noopener" style="color:var(--deep);margin-left:6px">查退回物流 ↗</a></p>` : ''}
              ${t.returnAddressText ? `<p class="hint">已下发退货地址：<b>${esc(t.returnAddressText)}</b></p>` : ''}
              ${t.claimIssue ? `<div class="alert err" style="margin-top:10px"><b>客户售后诉求：</b>${esc(t.claimIssueLabel)} ｜ 期望：${esc(t.claimWantLabel)}${t.claimHours != null ? ` ｜ 签收后 ${esc(t.claimHours)} 小时` : ''}<br>${esc(t.claimNote || '')}</div>` : ''}
              <h3 style="margin-top:14px">证据照片（点击放大）</h3>
              ${renderPhotoWall(t.claimPhotos, null)}
            </div>
            <div class="card">
              <h3>订单过程记录</h3>
              ${renderTimeline(t.events, false)}
            </div>
          </div>

          <div class="card">
            <h2>${isAfter ? '👑 代理售后初审与上报' : '👑 代理核价确认'}</h2>
            <p class="hint">你的每一步操作都会实时同步给老板观察台留痕；也可以直接点上方「去放行台查天气并顺丰发货」。</p>
            ${!isAfter ? `
              <label class="field"><span>对客零售价 (元)</span><input type="number" id="a-act-retail" value="${esc(t.retailPrice ?? myQ.sellPrice ?? t.customerBudget ?? '')}" placeholder="客户看到的成交价"></label>
              <label class="field"><span>向老板报备结算价 (元)</span><input type="number" id="a-act-buy" value="${esc(myQ.buyPrice ?? '')}" placeholder="仅你与老板可见，客户看不到"></label>
              <label class="field"><span>代理核单说明</span><textarea id="a-act-note" style="height:88px" placeholder="例如：已与客户确认品相和地址，准备安排顺丰发出">${esc(myQ.note || '')}</textarea></label>
              <div class="row"><button class="go" id="a-btn-quote" type="button"${P.loading ? ' disabled' : ''}>保存核价并同步老板</button></div>
            ` : `
              <label class="field"><span>建议对客退款/赔付额 (元，选填)</span><input type="number" id="a-act-refund" value="${esc(t.customerRefundAmount ?? '')}" placeholder="如建议换货可留空"></label>
              <label class="field"><span>代理初审意见 / 需客户补充内容</span><textarea id="a-act-note" style="height:96px" placeholder="写明开箱视频核验情况、建议退货还是换货"></textarea></label>
              <div class="field"><span>补充照片（选填，最多 4 张）</span><input type="file" id="a-photo-input" accept="image/*" multiple${P.uploading ? ' disabled' : ''}></div>
              ${renderPhotoWall(P.agentActionPhotos, 'agentAct')}
              <div class="row">
                <button class="go" id="a-btn-review-as" type="button"${P.loading || P.uploading ? ' disabled' : ''}>初审上报老板把关</button>
                <button class="line sm" id="a-btn-more-ev" type="button"${P.loading ? ' disabled' : ''}>让客户补资料</button>
              </div>
            `}
            <details style="margin-top:14px"><summary>直接回填发货顺丰单号</summary>
              <div class="fields" style="margin-top:8px">
                <label class="field"><span>快递</span><select id="a-ship-carrier">${CARRIERS.map((c) => `<option>${esc(c.name)}</option>`).join('')}</select></label>
                <label class="field"><span>快递单号</span><input id="a-ship-no" value="${esc(t.trackingNo || '')}" placeholder="顺丰单号"></label>
              </div>
              <button class="line sm" id="a-btn-ship" type="button">保存发货单号</button>
            </details>
          </div>
        </div>
      </section></div>`;
    }

    let tabBody = '';
    if (P.agentTab === 'create') {
      const c = P.agentCreate;
      tabBody = `<div class="card">
        <div class="head">
          <h2>✍️ 代客手动录单</h2>
          <button class="line sm" data-atab="list" type="button">返回我的客户单</button>
        </div>
        <div class="smart-bar">
          <input id="a-smart-addr" placeholder="智能粘贴客户发来的收件人+电话+地址，一键拆入下方">
          <button class="line sm" id="a-fill-addr" type="button">智能拆分</button>
        </div>
        <div class="fields">
          <label class="field"><span>品种 *</span><input data-ac="species" list="portal-species-list" value="${esc(c.species || '')}" placeholder="如 中华大锹"></label>
          <label class="field"><span>虫态</span><select data-ac="stage">${['成虫', '幼虫', '蛹'].map((x) => `<option${x === (c.stage || '成虫') ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>公母</span><select data-ac="sex"><option value="">待定</option>${['公', '母', '一对'].map((x) => `<option${x === c.sex ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>尺寸 mm</span><input data-ac="sizeMm" value="${esc(c.sizeMm || '')}" placeholder="如 78"></label>
          <label class="field"><span>对客零售价 (元)</span><input type="number" data-ac="retailPrice" value="${esc(c.retailPrice || '')}" placeholder="客户实付价"></label>
          <label class="field"><span>向老板报备结算价 (元)</span><input type="number" data-ac="buyPrice" value="${esc(c.buyPrice || '')}" placeholder="内部结算价"></label>
          <label class="field"><span>收货城市</span><select data-ac="toCity">${cityOptions(c.toCity || '')}</select></label>
          <label class="field"><span>收件人 *</span><input data-ac="receiverName" value="${esc(c.receiverName || '')}"></label>
          <label class="field"><span>收件电话 *</span><input data-ac="receiverPhone" value="${esc(c.receiverPhone || '')}"></label>
        </div>
        <label class="field"><span>详细地址</span><input data-ac="receiverAddress" value="${esc(c.receiverAddress || '')}"></label>
        <label class="field"><span>说明备注</span><textarea data-ac="agentNote" style="height:80px" placeholder="给老板观察台的备注">${esc(c.agentNote || '')}</textarea></label>
        <div class="row"><button class="go" id="a-create-submit" type="button"${P.loading ? ' disabled' : ''}>录入订单并同步云端</button></div>
      </div>`;
    } else {
      const list = P.agentTickets || [];
      tabBody = `
        <div class="tabs">
          ${[['', '我的全部客户单'], ['submitted', '新需求待确认'], ['after_sales', '售后与退货'], ['shipped', '已寄出在途']].map(([v, l]) => `<button data-astatus="${v}" aria-selected="${P.agentStatusFilter === v}">${l}</button>`).join('')}
        </div>
        <div class="ticket-list">
          ${list.length ? list.map((t) => {
            const myQ = t.myQuote;
            const profit = t.retailPrice != null && myQ?.buyPrice != null ? Math.round((t.retailPrice - myQ.buyPrice) * 100) / 100 : null;
            return `<div class="t-card" data-a-open="${esc(t.id)}">
              <div class="t-top">
                <div><span class="t-id">${esc(t.id)}</span> &nbsp; ${statusBadge(t.status, t.statusLabel)} ${t.isMyTurn ? '<span class="chain-pill cur">待我处理</span>' : ''}</div>
                <span class="hint" style="margin:0">${esc(fmtTime(t.updatedAt))}</span>
              </div>
              <div class="meta-row">
                <span><b>${esc(t.species)}</b> ${esc([t.sex, t.sizeMm && t.sizeMm + 'mm'].filter(Boolean).join(' '))}</span>
                <span>收件：<b>${esc(t.receiverName)}</b>（${esc(t.toCity || '待补')}）</span>
                <span>对客价：<b>${fmtMoney(t.retailPrice ?? t.customerBudget)}</b></span>
                ${profit != null ? `<span>预估收益：<b style="color:#a16207">¥${profit}</b></span>` : ''}
                ${t.claimPhotos?.length ? `<span>📷 照片 ${t.claimPhotos.length} 张</span>` : ''}
              </div>
            </div>`;
          }).join('') : '<div class="card"><p class="hint" style="margin:0">你名下暂时还没有客户订单。客户在统一客户站下单时选择你的名字，或点击「代客录单」后就会出现在这里。</p></div>'}
        </div>`;
    }

    return `<div class="portal-bg"><section class="wrap">
      ${speciesDatalist()}
      <div class="hero-banner">
        <div>
          <span class="hero-tag">👑 代理工作站 · 曜石黑金专属</span>
          <h1>${esc(me.name)}（${esc(me.code)}）</h1>
          <p>仅展示你本人负责的客户订单与售后，可随时核价、初审或前往放行台查天气发顺丰。</p>
        </div>
        <div class="row" style="margin:0">
          <button class="hero-btn-light" data-atab="create" type="button">+ 代客快速录单</button>
          <button class="hero-btn-ghost" id="agent-open-workbench" type="button">📦 打开放行发货台</button>
        </div>
      </div>
      <div class="kpi-grid">
        <div class="kpi"><b>${sum.total}</b><span>我的客户总单</span></div>
        <div class="kpi${sum.myTurn ? ' hot' : ''}"><b>${sum.myTurn}</b><span>待我跟进</span></div>
        <div class="kpi${sum.afterSales ? ' hot' : ''}"><b>${sum.afterSales}</b><span>售后/退货中</span></div>
        <div class="kpi"><b>${sum.shipped}</b><span>已寄出/结案</span></div>
        <div class="kpi"><b>¥${Math.round(sum.retailTotal)}</b><span>我的成交总额</span></div>
        <div class="kpi gold"><b>¥${Math.round(sum.estimatedProfit || 0)}</b><span>预估累计收益</span></div>
      </div>
      ${flash}
      ${tabBody}
    </section></div>`;
  }

  /* =====================================================================
   * 网站 3：👁️ 老板全景观察台（极夜深蓝指挥舱 — 纯观察监控，无发货功能）
   * ===================================================================== */
  function renderBossView() {
    const flash = P.flash ? `<div class="alert ${P.flash.type}">${esc(P.flash.text)}</div>` : '';

    if (!P.bossToken) {
      return `<div class="portal-bg"><section class="wrap">
        <div class="hero-banner">
          <div>
            <span class="hero-tag">👁️ 老板全景观察台 · 极夜深蓝指挥舱</span>
            <h1>只看全局与中间过程 · 无需一线发货</h1>
            <p>实时透明观察所有客户需求、每位代理的跟进报价、证据照片与顺丰双向物流。</p>
          </div>
        </div>
        <div class="card login-box">
          <h2>👁️ 老板观察台登录</h2>
          <p class="hint">输入老板管理密码进入全局观察视图。</p>
          ${P.bossLoginErr ? `<div class="alert err">${esc(P.bossLoginErr)}</div>` : ''}
          <label class="field"><span>老板管理密码</span><input id="b-login-pin" type="password" value="${esc(P._bPin || '')}" placeholder="请输入老板管理密码"></label>
          <div class="row"><button class="go" id="b-login-btn" type="button"${P.loading ? ' disabled' : ''}>${P.loading ? '验证中...' : '进入老板观察台'}</button></div>
        </div>
      </section></div>`;
    }

    const ov = P.bossOverview || { kpi: {}, agents: [], settings: {} };
    const kpi = ov.kpi || {};

    if (P.bossDetail) {
      const t = P.bossDetail;
      const outUrl = t.trackingNo ? trackLink(t.carrier, t.trackingNo) : '';
      const retUrl = t.returnTrackingNo ? trackLink(t.returnCarrier, t.returnTrackingNo) : '';
      const custUrl = `${location.origin}/?role=customer&id=${encodeURIComponent(t.id)}&k=${encodeURIComponent(t.accessToken)}`;
      const margin = t.retailPrice != null && t.bossCostPrice != null ? Math.round((t.retailPrice - t.bossCostPrice) * 100) / 100 : null;
      const defaultRetAddr = t.returnAddressText || P.bossDefaultReturnAddr || ov.settings?.defaultReturnAddressText || '';
      const agents = ov.agents || [];

      return `<div class="portal-bg"><section class="wrap">
        <div class="row" style="margin-top:0">
          <button class="line sm" id="b-back-list" type="button">← 返回全景订单列表</button>
          <button class="line sm" data-pcopy="${esc(custUrl)}" type="button">复制客户追踪链接</button>
          <button class="line sm" id="b-reload-detail" type="button">刷新最新动态</button>
        </div>
        ${flash}
        <div class="split-grid">
          <div>
            <div class="card" style="margin-bottom:16px">
              <div class="t-top">
                <div><span class="t-id">${esc(t.id)}</span> &nbsp; ${statusBadge(t.status, t.statusLabel)}</div>
                <span class="chain-pill cur">当前卡点：${esc(t.currentHolderName)}</span>
              </div>
              <div class="chain-pills">
                <span class="chain-pill">🌿 客户：${esc(t.receiverName || '未填')}</span>
                <span>→</span>
                <span class="tier-tag-1">👑 负责代理：${esc(t.ownerAgentName)}</span>
                <span>→</span>
                <span class="chain-pill cur">👁️ 老板观察</span>
              </div>
              <div class="meta-row">
                <span>品种：<b>${esc(t.species)}</b> ${esc([t.sex, t.stage, t.sizeMm && t.sizeMm + 'mm'].filter(Boolean).join(' '))}</span>
                <span>路线：<b>${esc(t.fromCity || '总仓')} → ${esc(t.toCity || '待定')}</b></span>
                <span>收件：<b>${esc(t.receiverName)}</b> ${esc(t.receiverPhone)}</span>
              </div>
              <p class="hint" style="margin-top:6px">详细地址：${esc(t.receiverAddress || '未填')}${t.customerNote ? ` ｜ 客户备注：${esc(t.customerNote)}` : ''}</p>
              <div class="price-grid">
                <div class="price-box"><small>客户预算</small><b>${fmtMoney(t.customerBudget)}</b></div>
                <div class="price-box"><small>对客零售价</small><b>${fmtMoney(t.retailPrice)}</b></div>
                <div class="price-box"><small>老板源头底价</small><b>${fmtMoney(t.bossCostPrice)}</b></div>
                <div class="price-box"><small>零售-底价毛利</small><b>${margin != null ? '¥' + margin : '待录底价'}</b></div>
              </div>
              ${(t.agentChain || []).some((a) => a.quote) ? `<div class="alert info"><b>代理中间报价透视（仅老板可见）：</b><br>${t.agentChain.filter((a) => a.quote).map((a) => `• ${esc(a.name)}：对客出价 ${fmtMoney(a.quote.sellPrice)} ｜ 报备结算价 ${fmtMoney(a.quote.buyPrice)}${a.quote.note ? ' ｜ 说明：' + esc(a.quote.note) : ''}`).join('<br>')}</div>` : ''}
              ${t.trackingNo ? `<div class="alert ok">代理已发货（只读追踪）：<b>${esc(t.carrier)} ${esc(t.trackingNo)}</b> <a class="line sm" style="margin-left:8px" href="${esc(outUrl)}" target="_blank" rel="noopener">查顺丰实时物流 ↗</a></div>` : ''}
              ${t.returnTrackingNo ? `<div class="alert warn">客户退货已寄出（只读追踪）：<b>${esc(t.returnCarrier)} ${esc(t.returnTrackingNo)}</b> <a class="line sm" style="margin-left:8px" href="${esc(retUrl)}" target="_blank" rel="noopener">查退回物流 ↗</a></div>` : ''}
              ${t.claimIssue ? `<div class="alert err"><b>售后/退货详情：</b>${esc(t.claimIssueLabel)} ｜ 期望：${esc(t.claimWantLabel)}${t.claimHours != null ? ` ｜ 签收后 ${esc(t.claimHours)} 小时` : ''}<br>客户说明：${esc(t.claimNote || '无')}${t.customerRefundAmount != null ? `<br>对客退款/赔付：<b>¥${esc(t.customerRefundAmount)}</b> ｜ 对代理结算退款：<b>${fmtMoney(t.bossRefundAmount)}</b>` : ''}</div>` : ''}
              <h3 style="margin-top:14px">证据照片墙（点击放大）</h3>
              ${renderPhotoWall(t.claimPhotos, null)}
            </div>

            <div class="card">
              <h2>👁️ 全链路中间过程时间轴（100% 透明留痕）</h2>
              <p class="hint">完整呈现客户提交、代理接单报价/初审/发货以及老板把关的每一步时间与细节。</p>
              ${renderTimeline(t.events, true)}
            </div>
          </div>

          <div class="card">
            <h2>老板把关与底价批注（无发货操作）</h2>
            <p class="hint">发货由代理在代理站完成；老板只需在此抽查过程、指派直客给代理，或在退货赔付时把关。</p>
            <div class="filter-bar" style="margin-bottom:12px">
              <select id="b-assign-code" style="flex:1">
                <option value="">指派 / 改派负责代理...</option>
                ${agents.filter((a) => a.active).map((a) => `<option value="${esc(a.code)}"${a.code === t.ownerAgentCode ? ' selected' : ''}>${esc(a.name)}（${esc(a.code)}）</option>`).join('')}
              </select>
              <button class="line sm" id="b-assign-btn" type="button"${P.loading ? ' disabled' : ''}>指派给该代理</button>
            </div>
            <div class="fields">
              <label class="field"><span>老板源头底价 (元，仅老板可见)</span><input type="number" id="b-act-cost" value="${esc(t.bossCostPrice ?? '')}" placeholder="如 320"></label>
              <label class="field"><span>确认对客零售价 (元)</span><input type="number" id="b-act-retail" value="${esc(t.retailPrice ?? t.customerBudget ?? '')}" placeholder="如 500"></label>
            </div>
            <div class="fields">
              <label class="field"><span>对客退款/赔付额 (元)</span><input type="number" id="b-act-cref" value="${esc(t.customerRefundAmount ?? '')}" placeholder="客户看到的实退额"></label>
              <label class="field"><span>对代理结算退款 (元)</span><input type="number" id="b-act-bref" value="${esc(t.bossRefundAmount ?? '')}" placeholder="与代理对账扣款"></label>
            </div>
            <label class="field"><span>退货仓库收件地址（同意退货时发给客户）</span><input id="b-act-retaddr" value="${esc(defaultRetAddr)}" placeholder="收件人 电话 省市区详细地址"></label>
            <label class="field"><span>对外处理结论（客户和代理可见）</span><textarea id="b-act-pubnote" style="height:78px" placeholder="例如：已核实照片，同意退货退款，请顺丰寄回总仓">${esc(t.resolutionNote || '')}</textarea></label>
            <label class="field"><span>老板私密审计备注（仅老板可见，代理和客户均看不到）</span><input id="b-act-note" placeholder="如：与代理按成本价结算，运费各半"></label>

            <div class="row">
              <button class="ok-btn sm" data-bact="approve_order" type="button"${P.loading ? ' disabled' : ''}>批准交代理安排</button>
              <button class="warn-btn sm" data-bact="approve_return" type="button"${P.loading ? ' disabled' : ''}>同意退货并下发地址</button>
              <button class="go sm" data-bact="approve_swap" type="button"${P.loading ? ' disabled' : ''}>同意换货</button>
              <button class="go sm" data-bact="approve_refund" type="button"${P.loading ? ' disabled' : ''}>同意退款/赔付</button>
              <button class="line sm" data-bact="mark_closed" type="button"${P.loading ? ' disabled' : ''}>标记结案</button>
              <button class="danger-btn sm" data-bact="reject" type="button"${P.loading ? ' disabled' : ''}>驳回</button>
            </div>
            <hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
            <h3>只记录观察批注 / 登记底价</h3>
            <div class="filter-bar" style="margin-bottom:8px">
              <select id="b-note-vis" style="width:175px">
                <option value="boss_only">仅老板私密留档</option>
                <option value="internal">批注给代理看</option>
                <option value="public">公开留言给客户</option>
              </select>
              <button class="line sm" data-bact="note" type="button"${P.loading ? ' disabled' : ''}>写入观察日志</button>
            </div>
          </div>
        </div>
      </section></div>`;
    }

    let body = '';
    if (P.bossTab === 'orders') {
      const agents = ov.agents || [];
      const list = P.bossTickets || [];
      body = `
        <div class="tabs">
          ${[['', '全部过程'], ['pending_boss', '待老板把关'], ['after_sales', '售后与退货'], ['submitted', '客户新单'], ['shipped', '已寄出在途'], ['closed', '已结案']].map(([v, l]) => `<button data-bstatus="${v}" aria-selected="${P.bossStatusFilter === v}">${l}</button>`).join('')}
        </div>
        <div class="filter-bar">
          <select id="b-filter-agent">
            <option value="">全部代理与直客</option>
            <option value="DIRECT"${P.bossAgentFilter === 'DIRECT' ? ' selected' : ''}>未指定代理（直客）</option>
            ${agents.map((a) => `<option value="${esc(a.code)}"${P.bossAgentFilter === a.code ? ' selected' : ''}>${esc(a.name)}（${esc(a.code)}）</option>`).join('')}
          </select>
          <input id="b-search" value="${esc(P.bossSearch)}" placeholder="搜索单号 / 品种 / 姓名 / 手机 / 顺丰单号" style="flex:1;min-width:220px">
          <button class="line sm" id="b-do-search" type="button">筛选</button>
        </div>
        <div class="ticket-list">
          ${list.length ? list.map((t) => `<div class="t-card" data-b-open="${esc(t.id)}">
            <div class="t-top">
              <div>
                <span class="t-id">${esc(t.id)}</span> &nbsp; ${statusBadge(t.status, t.statusLabel)}
                ${t.currentHolder === 'BOSS' && !['shipped', 'closed', 'rejected'].includes(t.status) ? '<span class="chain-pill cur">待老板把关</span>' : `<span class="chain-pill">当前在：${esc(t.currentHolderName)}</span>`}
              </div>
              <span class="hint" style="margin:0">${esc(fmtTime(t.updatedAt))}</span>
            </div>
            <div class="chain-pills">
              <span class="chain-pill">🌿 客户 ${esc(t.receiverName || '匿名')}</span>
              <span>→</span>
              <span class="tier-tag-1">👑 代理 ${esc(t.ownerAgentName)}</span>
              <span>→</span>
              <span class="chain-pill">👁️ 老板观察</span>
            </div>
            <div class="meta-row">
              <span><b>${esc(t.species)}</b> ${esc([t.sex, t.sizeMm && t.sizeMm + 'mm'].filter(Boolean).join(' '))}</span>
              <span>路线：<b>${esc(t.fromCity || '总仓')} → ${esc(t.toCity || '待定')}</b></span>
              <span>零售价：<b>${fmtMoney(t.retailPrice ?? t.customerBudget)}</b></span>
              <span>底价：<b>${fmtMoney(t.bossCostPrice)}</b></span>
              ${t.trackingNo ? `<span>去程：<b>${esc(t.trackingNo)}</b></span>` : ''}
              ${t.returnTrackingNo ? `<span>退回：<b>${esc(t.returnTrackingNo)}</b></span>` : ''}
              ${t.claimPhotos?.length ? `<span>📷 照片 ${t.claimPhotos.length} 张</span>` : ''}
            </div>
            ${t.latestEvent ? `<div class="latest-strip">最新动态（${esc(fmtTime(t.latestEvent.created_at))}）：<b>${esc(t.latestEvent.actor_name)}</b> · ${esc(t.latestEvent.action)}</div>` : ''}
          </div>`).join('') : '<div class="card"><p class="hint" style="margin:0">暂无符合条件的订单。</p></div>'}
        </div>`;
    } else if (P.bossTab === 'agents') {
      const agents = ov.agents || [];
      body = `
        <div class="card" style="margin-bottom:16px">
          <h2>代理名单与业绩观察</h2>
          <p class="hint">所有客户都在同一个客户站下单并选择对接代理；每位代理登录统一的代理站后，严格只看到自己名下的客户。</p>
          <div class="table-wrap">
            <table>
              <thead><tr><th>编号</th><th>代理名称</th><th>对客显示名称</th><th>客户单量</th><th>待处理</th><th>售后 / 退货率</th><th>成交额</th><th>退款额</th><th>状态</th><th>操作</th></tr></thead>
              <tbody>
                ${agents.map((a) => `<tr>
                  <td><span class="tier-tag-1">${esc(a.code)}</span></td>
                  <td><b>${esc(a.name)}</b></td>
                  <td>${esc(a.publicLabel)}</td>
                  <td>${a.totalOrders}</td>
                  <td>${a.pendingCount ? `<b style="color:var(--red)">${a.pendingCount}</b>` : '0'}</td>
                  <td>${a.afterSalesCount} (${a.returnRate}%)</td>
                  <td>¥${Math.round(a.retailTotal)}</td>
                  <td>¥${Math.round(a.refundTotal)}</td>
                  <td>${a.active ? '<span class="badge b-shipped">接单中</span>' : '<span class="badge b-rejected">已停用</span>'}</td>
                  <td>
                    <div class="row" style="margin:0;gap:6px">
                      <button class="line sm" data-toggle-agent="${esc(a.code)}:${a.active ? '0' : '1'}" type="button">${a.active ? '停用' : '启用'}</button>
                      <button class="line sm" data-reset-apass="${esc(a.code)}" type="button">改口令</button>
                    </div>
                  </td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="card">
          <h2>新增代理账号</h2>
          <p class="hint">新增后，该代理会立刻出现在统一客户站的「对接代理」下拉选项里，并可用统一代理站网址登录查看自己的客户。</p>
          <div class="fields">
            <label class="field"><span>代理编号 *</span><input id="na-code" placeholder="例如：A03"></label>
            <label class="field"><span>代理名称 *</span><input id="na-name" placeholder="例如：小张"></label>
            <label class="field"><span>客户页显示名称</span><input id="na-label" placeholder="如 小张虫铺（留空同代理名称）"></label>
            <label class="field"><span>登录口令 *</span><input id="na-pass" type="password" autocomplete="new-password" placeholder="设置独立口令"></label>
            <label class="field"><span>微信 / 手机号</span><input id="na-phone" placeholder="选填"></label>
          </div>
          <div class="row"><button class="go" id="na-submit" type="button"${P.loading ? ' disabled' : ''}>创建代理账号</button></div>
        </div>`;
    } else {
      const s = ov.settings || {};
      body = `<div class="card" style="max-width:700px">
        <h2>默认退货仓库地址 & 老板密码设置</h2>
        <p class="hint">设好退货仓库地址后，以后同意退货会自动发给客户，客户直接一键跳顺丰寄回。</p>
        <div class="fields">
          <label class="field"><span>平台名称</span><input id="set-shop" value="${esc(s.shopName || '虫运放行台')}"></label>
          <label class="field"><span>退货收件人</span><input id="set-wname" value="${esc(s.returnWarehouseName || '')}" placeholder="如 总仓售后部"></label>
          <label class="field"><span>退货收件电话</span><input id="set-wphone" value="${esc(s.returnWarehousePhone || '')}" placeholder="11位手机号"></label>
          <label class="field"><span>退货仓库城市</span><select id="set-wcity">${cityOptions(s.returnWarehouseCity || '')}</select></label>
        </div>
        <label class="field"><span>退货仓库详细地址</span><input id="set-waddr" value="${esc(s.returnWarehouseAddress || '')}" placeholder="省市区街道门牌"></label>
        <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
        <label class="field short"><span>修改老板登录密码（不改留空）</span><input id="set-pin" type="password" placeholder="输入新密码（至少4位）"></label>
        <div class="row"><button class="go" id="set-save" type="button"${P.loading ? ' disabled' : ''}>保存设置</button></div>
      </div>`;
    }

    return `<div class="portal-bg"><section class="wrap">
      <div class="hero-banner">
        <div>
          <span class="hero-tag">👁️ 老板全景观察台 · 极夜深蓝指挥舱 · 纯观察无发货</span>
          <h1>全链路实时观察与终审驾驶舱</h1>
          <p>一屏洞察所有客户需求、每位代理的跟进与发货进度，每一步透明留痕。</p>
        </div>
        <div class="tabs" style="margin:0">
          <button data-btab="orders" aria-selected="${P.bossTab === 'orders'}">全景订单观察</button>
          <button data-btab="agents" aria-selected="${P.bossTab === 'agents'}">代理与对账</button>
          <button data-btab="settings" aria-selected="${P.bossTab === 'settings'}">退货仓与密码</button>
        </div>
      </div>
      <div class="kpi-grid">
        <div class="kpi blue"><b>${kpi.total ?? 0}</b><span>全平台总单</span></div>
        <div class="kpi${kpi.pendingBoss ? ' hot' : ''}"><b>${kpi.pendingBoss ?? 0}</b><span>待老板把关</span></div>
        <div class="kpi"><b>${kpi.inAgentFlow ?? 0}</b><span>代理跟进中</span></div>
        <div class="kpi${kpi.afterSalesActive ? ' hot' : ''}"><b>${kpi.afterSalesActive ?? 0}</b><span>售后/退货中</span></div>
        <div class="kpi"><b>${kpi.shipped ?? 0}</b><span>已寄出/结案</span></div>
        <div class="kpi blue"><b>¥${Math.round(kpi.retailTotal || 0)}</b><span>成交总额</span></div>
        <div class="kpi"><b>¥${Math.round(kpi.bossRefundTotal || 0)}</b><span>源头退款额</span></div>
      </div>
      ${flash}
      ${body}
    </section></div>`;
  }

  function renderPortal() {
    syncHeader();
    const role = window.APP_ROLE;
    if (role === 'workbench') {
      if (window.WorkbenchBridge?.render) window.WorkbenchBridge.render();
      return;
    }
    let html = '';
    if (role === 'customer') html = renderCustomerView();
    else if (role === 'agent') html = renderAgentView();
    else if (role === 'boss') html = renderBossView();
    if (P.lightboxUrl) {
      html += `<div class="lightbox" id="lightbox"><img src="${esc(P.lightboxUrl)}" alt="证据大图"></div>`;
    }
    $('#view').innerHTML = html;
  }

  /* ---------- 数据加载 ---------- */
  async function loadPublicAgents() {
    try {
      const res = await api('/api/public/agents');
      P.publicAgents = res.agents || [];
    } catch {}
  }

  async function loadAgentData() {
    if (!P.agentToken) return;
    P.loading = true;
    renderPortal();
    try {
      const qs = P.agentStatusFilter ? `?status=${encodeURIComponent(P.agentStatusFilter)}` : '';
      const data = await api('/api/agent/tickets' + qs, { token: P.agentToken });
      P.agentInfo = data.agent;
      P.agentSummary = data.summary;
      P.agentTickets = data.tickets || [];
    } catch (e) {
      setFlash('err', e.message);
    } finally {
      P.loading = false;
      renderPortal();
    }
  }

  async function loadAgentDetail(id) {
    if (!P.agentToken) return;
    P.loading = true;
    renderPortal();
    try {
      const data = await api(`/api/agent/tickets/${encodeURIComponent(id)}`, { token: P.agentToken });
      P.agentDetail = data.ticket;
      P.agentActionPhotos = [];
    } catch (e) {
      setFlash('err', e.message);
    } finally {
      P.loading = false;
      renderPortal();
    }
  }

  async function loadBossData() {
    if (!P.bossToken) return;
    P.loading = true;
    renderPortal();
    try {
      const params = new URLSearchParams();
      if (P.bossStatusFilter) params.set('status', P.bossStatusFilter);
      if (P.bossAgentFilter) params.set('agent', P.bossAgentFilter);
      if (P.bossSearch) params.set('q', P.bossSearch);
      const [ov, list] = await Promise.all([
        api('/api/boss/overview', { token: P.bossToken }),
        api('/api/boss/tickets' + (params.toString() ? '?' + params.toString() : ''), { token: P.bossToken }),
      ]);
      P.bossOverview = ov;
      P.bossTickets = list.tickets || [];
    } catch (e) {
      setFlash('err', e.message);
    } finally {
      P.loading = false;
      renderPortal();
    }
  }

  async function loadBossDetail(id) {
    if (!P.bossToken) return;
    P.loading = true;
    renderPortal();
    try {
      const data = await api(`/api/boss/tickets/${encodeURIComponent(id)}`, { token: P.bossToken });
      P.bossDetail = data.ticket;
      P.bossDefaultReturnAddr = data.defaultReturnAddressText || '';
    } catch (e) {
      setFlash('err', e.message);
    } finally {
      P.loading = false;
      renderPortal();
    }
  }

  async function lookupCustomerTicket(id, k, phone4) {
    if (!id) { setFlash('err', '请输入单号或虫号'); return renderPortal(); }
    P.loading = true;
    setFlash(null, '');
    renderPortal();
    try {
      const q = new URLSearchParams({ id: id.trim().toUpperCase() });
      if (k) q.set('k', k.trim());
      if (phone4) q.set('phone4', phone4.trim());
      const data = await api('/api/customer/ticket?' + q.toString());
      P.custTicket = data.ticket;
      P.custTrackQuery = { id: data.ticket.id, k: data.ticket.accessToken || k || '', phone4: phone4 || '' };
      rememberMyTicket(data.ticket);
    } catch (e) {
      P.custTicket = null;
      setFlash('err', e.message);
    } finally {
      P.loading = false;
      renderPortal();
    }
  }

  async function switchRole(nextRole, opts = {}) {
    window.APP_ROLE = nextRole;
    setFlash(null, '');
    P.lightboxUrl = '';
    if (!opts.keepUrl) {
      const u = new URL(location.href);
      u.searchParams.set('role', nextRole);
      if (nextRole !== 'customer') { u.searchParams.delete('id'); u.searchParams.delete('k'); }
      u.searchParams.delete('agent');
      u.searchParams.delete('lock');
      history.replaceState(null, '', u.pathname + u.search);
    }
    if (nextRole === 'workbench') {
      syncHeader();
      if (window.WorkbenchBridge?.render) window.WorkbenchBridge.render();
      return;
    }
    renderPortal();
    if (nextRole === 'customer' && !P.publicAgents.length) {
      await loadPublicAgents();
      renderPortal();
    }
    if (nextRole === 'agent' && P.agentToken) await loadAgentData();
    if (nextRole === 'boss' && P.bossToken) await loadBossData();
  }

  /* ---------- 粘贴与输入绑定 ---------- */
  document.addEventListener('paste', (e) => {
    if (window.APP_ROLE === 'workbench') return;
    if (e.target.id === 'c-smart-addr' || e.target.id === 'a-smart-addr') {
      const raw = e.clipboardData.getData('text/plain');
      if (!raw || !raw.trim()) return;
      e.preventDefault();
      const got = parseAddressBlock(raw);
      const target = e.target.id === 'c-smart-addr' ? P.custOrder : P.agentCreate;
      if (got.receiver) target.receiverName = got.receiver;
      if (got.phone) target.receiverPhone = got.phone;
      if (got.to) target.toCity = got.to;
      if (got.address) target.receiverAddress = got.address;
      renderPortal();
    }
  });

  document.addEventListener('input', (e) => {
    if (window.APP_ROLE === 'workbench') return;
    const t = e.target;
    const d = t.dataset;
    if (d.co) P.custOrder[d.co] = t.value;
    else if (d.ca) P.custAfter[d.ca] = t.value;
    else if (d.ac) P.agentCreate[d.ac] = t.value;
    else if (t.id === 'c-q-id') P.custTrackQuery.id = t.value;
    else if (t.id === 'c-q-phone4') P.custTrackQuery.phone4 = t.value;
    else if (t.id === 'c-ret-no') P.custReturnNo = t.value;
    else if (t.id === 'a-login-code') P.agentLoginCode = t.value;
    else if (t.id === 'a-login-pass') P.agentLoginPass = t.value;
    else if (t.id === 'b-login-pin') P._bPin = t.value;
    else if (t.id === 'b-search') P.bossSearch = t.value;
  });

  document.addEventListener('change', async (e) => {
    if (window.APP_ROLE === 'workbench') return;
    const t = e.target;
    const d = t.dataset;
    if (d.co) { P.custOrder[d.co] = t.value; return; }
    if (d.ca) { P.custAfter[d.ca] = t.value; return; }
    if (d.ac) { P.agentCreate[d.ac] = t.value; return; }
    if (d.caChk) { P.custAfter.claimChecks[d.caChk] = t.checked; return; }
    if (t.id === 'c-ret-carrier') { P.custReturnCarrier = t.value; return; }
    if (t.id === 'c-photo-input') {
      await uploadPhotos(t.files, P.custAfter.photos, P.custAfter.ticketId || 'pending');
      return;
    }
    if (t.id === 'a-photo-input') {
      await uploadPhotos(t.files, P.agentActionPhotos, P.agentDetail?.id || 'pending');
      return;
    }
    if (t.id === 'b-filter-agent') {
      P.bossAgentFilter = t.value;
      await loadBossData();
    }
  });

  /* ---------- 点击事件总路由 ---------- */
  document.addEventListener('click', async (e) => {
    if (e.target.id === 'lightbox' || e.target.closest?.('#lightbox')) {
      P.lightboxUrl = '';
      return renderPortal();
    }
    const zoomImg = e.target.closest('img[data-zoom]');
    if (zoomImg) {
      P.lightboxUrl = zoomImg.dataset.zoom;
      return renderPortal();
    }

    const roleBtn = e.target.closest('button[data-role]');
    if (roleBtn) {
      P.locked = false;
      return switchRole(roleBtn.dataset.role);
    }
    if (e.target.closest('#unlock-roles')) {
      P.locked = false;
      return renderPortal();
    }

    if (window.APP_ROLE === 'workbench') return;

    const aCard = e.target.closest('[data-a-open]');
    if (aCard && !e.target.closest('button,a')) return loadAgentDetail(aCard.dataset.aOpen);
    const bCard = e.target.closest('[data-b-open]');
    if (bCard && !e.target.closest('button,a')) return loadBossDetail(bCard.dataset.bOpen);

    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;

    if (d.pcopy) {
      const old = b.textContent;
      try { await navigator.clipboard.writeText(d.pcopy); b.textContent = '已复制 ✓'; }
      catch { b.textContent = '复制失败'; }
      setTimeout(() => { b.textContent = old; }, 1600);
      return;
    }

    if (d.delPhoto) {
      const [grp, idx] = d.delPhoto.split(':');
      if (grp === 'custAfter') P.custAfter.photos.splice(+idx, 1);
      if (grp === 'agentAct') P.agentActionPhotos.splice(+idx, 1);
      return renderPortal();
    }

    /* ---- 客户站动作 ---- */
    if (d.ctab) { P.custTab = d.ctab; setFlash(null, ''); return renderPortal(); }
    if (d.caPick) { const [k, v] = d.caPick.split(':'); P.custAfter[k] = v; return renderPortal(); }
    if (b.id === 'c-fill-addr') {
      const raw = $('#c-smart-addr')?.value?.trim();
      if (!raw) return;
      const got = parseAddressBlock(raw);
      if (got.receiver) P.custOrder.receiverName = got.receiver;
      if (got.phone) P.custOrder.receiverPhone = got.phone;
      if (got.to) P.custOrder.toCity = got.to;
      if (got.address) P.custOrder.receiverAddress = got.address;
      return renderPortal();
    }
    if (b.id === 'c-submit-order') {
      const payload = { ...P.custOrder, agentCode: P.custOrder.agentCode || undefined };
      P.loading = true; setFlash(null, ''); renderPortal();
      try {
        const res = await api('/api/customer/orders', { method: 'POST', body: payload });
        P.custTicket = res.ticket;
        P.custTrackQuery = { id: res.ticket.id, k: res.ticket.accessToken, phone4: '' };
        rememberMyTicket(res.ticket);
        P.custOrder = { stage: '成虫', sex: '', toCity: '', agentCode: payload.agentCode || '' };
        P.custTab = 'track';
        setFlash('ok', `需求单提交成功！您的单号为 ${res.ticket.id}，已通知对接代理跟进。`);
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }
    if (b.id === 'c-submit-after') {
      const a = P.custAfter;
      const payload = {
        ticketId: a.ticketId, accessToken: a.accessToken, phone4: a.phone4,
        species: a.species, receiverName: a.receiverName, receiverPhone: a.receiverPhone,
        trackingNo: a.trackingNo, agentCode: a.agentCode || undefined,
        claimIssue: a.claimIssue, claimWant: a.claimWant, claimHours: a.claimHours,
        claimChecks: a.claimChecks, claimNote: a.claimNote, photos: a.photos,
      };
      P.loading = true; setFlash(null, ''); renderPortal();
      try {
        const res = await api('/api/customer/after-sales', { method: 'POST', body: payload });
        P.custTicket = res.ticket;
        P.custTrackQuery = { id: res.ticket.id, k: res.ticket.accessToken, phone4: '' };
        rememberMyTicket(res.ticket);
        P.custAfter.photos = []; P.custAfter.claimNote = ''; P.custTab = 'track';
        setFlash('ok', `售后申请已提交（单号 ${res.ticket.id}），凭证已同步送达审核。`);
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }
    if (b.id === 'c-lookup-btn') return lookupCustomerTicket(P.custTrackQuery.id, '', P.custTrackQuery.phone4);
    if (b.id === 'c-refresh-ticket' && P.custTicket) return lookupCustomerTicket(P.custTicket.id, P.custTicket.accessToken, P.custTrackQuery.phone4);
    if (d.openRecent) { const [id, k] = d.openRecent.split('|'); return lookupCustomerTicket(id, k, ''); }
    if (b.id === 'c-go-after' && P.custTicket) {
      P.custAfter.ticketId = P.custTicket.id; P.custAfter.accessToken = P.custTicket.accessToken;
      P.custTab = 'after'; setFlash(null, ''); return renderPortal();
    }
    if (b.id === 'c-jump-sf-return') {
      const addr = b.dataset.addr || '';
      if (addr) { try { await navigator.clipboard.writeText(addr); setFlash('ok', '已自动复制退货仓库地址！在顺丰页面点「智能填写」直接粘贴即可。'); } catch {} }
      window.open(getCarrier('顺丰速运').orderUrl, '_blank', 'noopener');
      return renderPortal();
    }
    if (b.id === 'c-submit-ret-track' && P.custTicket) {
      const payload = {
        ticketId: P.custTicket.id, accessToken: P.custTicket.accessToken,
        returnCarrier: P.custReturnCarrier, returnTrackingNo: P.custReturnNo,
      };
      P.loading = true; renderPortal();
      try {
        const res = await api('/api/customer/return-tracking', { method: 'POST', body: payload });
        P.custTicket = res.ticket; P.custReturnNo = '';
        setFlash('ok', '退货单号已同步给代理与总仓，正在等待签收处理。');
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }

    /* ---- 代理站动作 ---- */
    if (b.id === 'a-login-btn') {
      const code = ($('#a-login-code')?.value || '').trim().toUpperCase();
      const passcode = ($('#a-login-pass')?.value || '').trim();
      P.agentLoginCode = code; P.agentLoginPass = passcode; P.agentLoginErr = '';
      P.loading = true; renderPortal();
      try {
        const res = await api('/api/auth/agent', { method: 'POST', body: { code, passcode } });
        P.agentToken = res.token; P.agentInfo = res.agent; P.agentDetail = null;
        localStorage.setItem(AGENT_TOKEN_KEY, res.token);
        await loadAgentData();
      } catch (err) {
        P.agentLoginErr = err.message; P.loading = false; renderPortal();
      }
      return;
    }
    if (b.id === 'agent-logout') {
      P.agentToken = ''; P.agentInfo = null; P.agentDetail = null;
      localStorage.removeItem(AGENT_TOKEN_KEY);
      localStorage.removeItem('beetle-hub-agent1-token');
      return renderPortal();
    }
    if (b.id === 'agent-refresh') {
      if (P.agentDetail) return loadAgentDetail(P.agentDetail.id);
      return loadAgentData();
    }
    if (d.atab) {
      P.agentTab = d.atab; P.agentDetail = null; setFlash(null, '');
      if (d.atab === 'list') return loadAgentData();
      return renderPortal();
    }
    if (d.astatus !== undefined) { P.agentStatusFilter = d.astatus; return loadAgentData(); }
    if (b.id === 'a-back-list') { P.agentDetail = null; setFlash(null, ''); return loadAgentData(); }
    if (b.id === 'a-reload-detail' && P.agentDetail) return loadAgentDetail(P.agentDetail.id);
    if (b.id === 'agent-open-workbench') return switchRole('workbench');
    if (b.id === 'agent-load-workbench' && P.agentDetail) {
      if (window.WorkbenchBridge?.loadFromCloud) window.WorkbenchBridge.loadFromCloud(P.agentDetail);
      return;
    }
    if (b.id === 'a-fill-addr') {
      const raw = $('#a-smart-addr')?.value?.trim();
      if (!raw) return;
      const got = parseAddressBlock(raw);
      if (got.receiver) P.agentCreate.receiverName = got.receiver;
      if (got.phone) P.agentCreate.receiverPhone = got.phone;
      if (got.to) P.agentCreate.toCity = got.to;
      if (got.address) P.agentCreate.receiverAddress = got.address;
      return renderPortal();
    }
    if (b.id === 'a-create-submit') {
      const payload = { ...P.agentCreate };
      P.loading = true; setFlash(null, ''); renderPortal();
      try {
        const res = await api('/api/agent/orders', { method: 'POST', token: P.agentToken, body: payload });
        P.agentCreate = { stage: '成虫', transitDays: '1' };
        P.agentTab = 'list'; P.agentDetail = res.ticket;
        setFlash('ok', `代客录单成功（单号 ${res.ticket.id}），已同步给老板观察台！`);
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }
    if (b.id === 'a-btn-quote' && P.agentDetail) {
      const payload = {
        action: 'quote_forward',
        retailPrice: $('#a-act-retail')?.value,
        sellPrice: $('#a-act-retail')?.value,
        buyPrice: $('#a-act-buy')?.value,
        note: $('#a-act-note')?.value,
      };
      P.loading = true; renderPortal();
      try {
        const res = await api(`/api/agent/tickets/${encodeURIComponent(P.agentDetail.id)}/action`, { method: 'POST', token: P.agentToken, body: payload });
        P.agentDetail = res.ticket;
        setFlash('ok', '核价与说明已保存并同步老板观察台！');
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }
    if ((b.id === 'a-btn-review-as' || b.id === 'a-btn-more-ev') && P.agentDetail) {
      const isReview = b.id === 'a-btn-review-as';
      const payload = {
        action: isReview ? 'review_after_sales' : 'request_more_evidence',
        customerRefundAmount: $('#a-act-refund')?.value,
        note: $('#a-act-note')?.value,
        photos: P.agentActionPhotos,
      };
      P.loading = true; renderPortal();
      try {
        const res = await api(`/api/agent/tickets/${encodeURIComponent(P.agentDetail.id)}/action`, { method: 'POST', token: P.agentToken, body: payload });
        P.agentDetail = res.ticket; P.agentActionPhotos = [];
        setFlash('ok', isReview ? '售后初审已上报老板把关！' : '已通知客户补充资料');
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }
    if (b.id === 'a-btn-ship' && P.agentDetail) {
      const payload = { action: 'update_tracking', carrier: $('#a-ship-carrier')?.value, trackingNo: $('#a-ship-no')?.value, shipped: true };
      P.loading = true; renderPortal();
      try {
        const res = await api(`/api/agent/tickets/${encodeURIComponent(P.agentDetail.id)}/action`, { method: 'POST', token: P.agentToken, body: payload });
        P.agentDetail = res.ticket;
        setFlash('ok', '发货单号已保存并同步给客户与老板观察台。');
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }

    /* ---- 老板观察台动作 ---- */
    if (b.id === 'b-login-btn') {
      const pin = ($('#b-login-pin')?.value || '').trim();
      P._bPin = pin; P.bossLoginErr = ''; P.loading = true; renderPortal();
      try {
        const res = await api('/api/auth/boss', { method: 'POST', body: { pin } });
        P.bossToken = res.token; localStorage.setItem(BOSS_TOKEN_KEY, res.token); P.bossDetail = null;
        await loadBossData();
      } catch (err) { P.bossLoginErr = err.message; P.loading = false; renderPortal(); }
      return;
    }
    if (b.id === 'boss-logout') { P.bossToken = ''; P.bossDetail = null; localStorage.removeItem(BOSS_TOKEN_KEY); return renderPortal(); }
    if (b.id === 'boss-refresh') { if (P.bossDetail) return loadBossDetail(P.bossDetail.id); return loadBossData(); }
    if (d.btab) { P.bossTab = d.btab; P.bossDetail = null; setFlash(null, ''); return loadBossData(); }
    if (d.bstatus !== undefined) { P.bossStatusFilter = d.bstatus; return loadBossData(); }
    if (b.id === 'b-do-search') { P.bossSearch = $('#b-search')?.value || ''; return loadBossData(); }
    if (b.id === 'b-back-list') { P.bossDetail = null; setFlash(null, ''); return loadBossData(); }
    if (b.id === 'b-reload-detail' && P.bossDetail) return loadBossDetail(P.bossDetail.id);
    if (b.id === 'b-assign-btn' && P.bossDetail) {
      const agentCode = $('#b-assign-code')?.value;
      if (!agentCode) return;
      P.loading = true; setFlash(null, ''); renderPortal();
      try {
        const res = await api(`/api/boss/tickets/${encodeURIComponent(P.bossDetail.id)}/action`, {
          method: 'POST', token: P.bossToken, body: { action: 'assign_agent', agentCode },
        });
        P.bossDetail = res.ticket;
        setFlash('ok', `已指派给代理 ${res.ticket.ownerAgentName} 跟进！`);
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }
    if (d.bact && P.bossDetail) {
      const pubVal = $('#b-act-pubnote')?.value;
      const noteVal = $('#b-act-note')?.value;
      const payload = {
        action: d.bact,
        bossCostPrice: $('#b-act-cost')?.value,
        retailPrice: $('#b-act-retail')?.value,
        customerRefundAmount: $('#b-act-cref')?.value,
        bossRefundAmount: $('#b-act-bref')?.value,
        returnAddressText: $('#b-act-retaddr')?.value,
        publicNote: pubVal,
        note: noteVal || (d.bact === 'note' ? pubVal : ''),
        visibility: $('#b-note-vis')?.value,
      };
      P.loading = true; setFlash(null, ''); renderPortal();
      try {
        const res = await api(`/api/boss/tickets/${encodeURIComponent(P.bossDetail.id)}/action`, { method: 'POST', token: P.bossToken, body: payload });
        P.bossDetail = res.ticket;
        setFlash('ok', `把关指令已写入全链路时间轴（当前状态：${res.ticket.statusLabel}）`);
      } catch (err) { setFlash('err', err.message); }
      finally { P.loading = false; renderPortal(); }
      return;
    }
    if (b.id === 'na-submit') {
      const payload = {
        code: $('#na-code')?.value, name: $('#na-name')?.value, publicLabel: $('#na-label')?.value,
        passcode: $('#na-pass')?.value, phone: $('#na-phone')?.value,
      };
      P.loading = true; setFlash(null, ''); renderPortal();
      try {
        await api('/api/boss/agents', { method: 'POST', token: P.bossToken, body: payload });
        setFlash('ok', '新代理账号创建成功！客户在统一客户站下单时即可选择该代理。');
        await loadBossData();
      } catch (err) { setFlash('err', err.message); P.loading = false; renderPortal(); }
      return;
    }
    if (d.toggleAgent) {
      const [code, flag] = d.toggleAgent.split(':');
      try {
        await api(`/api/boss/agents/${encodeURIComponent(code)}`, { method: 'PATCH', token: P.bossToken, body: { active: flag === '1' } });
        setFlash('ok', `代理 ${code} 状态已更新`);
        await loadBossData();
      } catch (err) { setFlash('err', err.message); renderPortal(); }
      return;
    }
    if (d.resetApass) {
      const nextPass = prompt(`请输入代理 ${d.resetApass} 的新登录口令：`);
      if (!nextPass || !nextPass.trim()) return;
      try {
        await api(`/api/boss/agents/${encodeURIComponent(d.resetApass)}`, { method: 'PATCH', token: P.bossToken, body: { passcode: nextPass.trim() } });
        setFlash('ok', `代理 ${d.resetApass} 口令已重置`);
        renderPortal();
      } catch (err) { setFlash('err', err.message); renderPortal(); }
      return;
    }
    if (b.id === 'set-save') {
      const payload = {
        shopName: $('#set-shop')?.value, returnWarehouseName: $('#set-wname')?.value,
        returnWarehousePhone: $('#set-wphone')?.value, returnWarehouseCity: $('#set-wcity')?.value,
        returnWarehouseAddress: $('#set-waddr')?.value, newBossPin: $('#set-pin')?.value,
      };
      P.loading = true; setFlash(null, ''); renderPortal();
      try {
        await api('/api/boss/settings', { method: 'POST', token: P.bossToken, body: payload });
        setFlash('ok', '系统设置已保存到云端数据库！');
        await loadBossData();
      } catch (err) { setFlash('err', err.message); P.loading = false; renderPortal(); }
    }
  });

  /* ---------- 与放行发货台桥接（供代理发货回写，老板端无发货） ---------- */
  window.PortalBridge = {
    syncHeader,
    canSyncWorkbench: () => Boolean(P.agentToken),
    async syncWorkbenchOrder(stateObj, shipped) {
      if (!P.agentToken) throw new Error('请先在代理站登录');
      const res = await api(`/api/agent/tickets/${encodeURIComponent(stateObj.id)}/action`, {
        method: 'POST',
        token: P.agentToken,
        body: {
          action: 'update_tracking',
          carrier: stateObj.express?.company || '顺丰速运',
          serviceType: stateObj.express?.service || '顺丰特快',
          trackingNo: stateObj.express?.trackingNo || '',
          fromCity: stateObj.o.from,
          toCity: stateObj.o.to,
          gateLevel: stateObj.level ?? stateObj.verdict?.level ?? null,
          shipped: Boolean(shipped),
          allowNoTracking: true,
        },
      });
      return res.ticket;
    },
  };

  /* ---------- 启动路由 ---------- */
  async function boot() {
    const q = new URLSearchParams(location.search);
    const qRole = q.get('role');
    const qId = (q.get('id') || '').trim().toUpperCase();
    const qK = (q.get('k') || '').trim();
    if (q.get('lock') === '1') P.locked = true;

    if (qId && qK) {
      P.locked = true;
      P.custTab = 'track';
      window.APP_ROLE = 'customer';
      await loadPublicAgents();
      renderPortal();
      await lookupCustomerTicket(qId, qK, '');
      return;
    }

    if (qRole === 'customer') {
      await switchRole('customer', { keepUrl: true });
    } else if (qRole === 'agent' || qRole === 'agent1' || qRole === 'agent2') {
      await switchRole('agent', { keepUrl: true });
    } else if (qRole === 'workbench') {
      await switchRole('workbench', { keepUrl: true });
    } else {
      await switchRole('boss', { keepUrl: true });
    }
  }

  boot();
})();
