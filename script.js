// ==========================================
// Firebase Realtime Database URL（設定済み）
// ==========================================
const FIREBASE_DB_URL = "https://himalaya-poker-default-rtdb.firebaseio.com";

// データベースの保存先エンドポイント
const DB_ENDPOINT = `${FIREBASE_DB_URL.replace(/\/$/, '')}/himalaya_poker.json`;

// アプリ状態
let state = {
  members: [],
  games: []
};

// 編集中の対局ID（nullなら新規作成）
let editingGameId = null;

// 集計表示モード（'monthly' = 月間, 'all' = 通算）
let summaryMode = 'monthly';

// ステータス表示更新
function setSyncStatus(text, type) {
  const el = document.getElementById('sync-status');
  if (!el) return;
  el.textContent = text;
  el.className = `sync-badge ${type || ''}`;
}

// クラウドから最新データを取得（全メンバー共通データ）
async function fetchCloudData(manual = false) {
  try {
    const res = await fetch(`${DB_ENDPOINT}?t=${Date.now()}`);
    if (!res.ok) throw new Error('通信エラー');
    const data = await res.json();

    if (data) {
      state.members = Array.isArray(data.members) ? data.members : [];
      state.games = Array.isArray(data.games) ? data.games : [];
    } else {
      state.members = [];
      state.games = [];
    }

    setSyncStatus('全員と同期中', 'online');
    renderAll();
    if (manual) showToast('最新データに更新しました');
  } catch (e) {
    console.error('クラウド取得エラー:', e);
    setSyncStatus('接続エラー', 'error');
  }
}

// クラウドへ保存（全員に即時反映）
async function saveCloudData() {
  try {
    setSyncStatus('保存中...', '');
    const res = await fetch(DB_ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state)
    });
    if (!res.ok) throw new Error('保存エラー');

    setSyncStatus('全員と同期中', 'online');
    return true;
  } catch (e) {
    console.error('クラウド保存エラー:', e);
    setSyncStatus('保存失敗', 'error');
    alert('データの保存に失敗しました。通信環境を確認してください。');
    return false;
  }
}

// 日付の初期値セット
function initDates() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');

  const dateEl = document.getElementById('game-date');
  const monthEl = document.getElementById('month-selector');
  if (dateEl) dateEl.value = `${yyyy}-${mm}-${dd}`;
  if (monthEl) monthEl.value = `${yyyy}-${mm}`;
}

// タブ切り替え
function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach(c => {
    c.classList.toggle('active', c.id === `tab-${tabName}`);
  });

  if (tabName === 'monthly') renderMonthlySummary();
  if (tabName === 'history') renderHistory();
  if (tabName === 'members') renderMemberManageList();
}

// 集計モード切り替え（月間 / 通算）
function setSummaryMode(mode) {
  summaryMode = mode;
  document.getElementById('btn-mode-monthly').classList.toggle('active', mode === 'monthly');
  document.getElementById('btn-mode-all').classList.toggle('active', mode === 'all');

  const monthWrap = document.getElementById('month-selector-wrap');
  if (monthWrap) {
    monthWrap.classList.toggle('hidden', mode === 'all');
  }

  renderMonthlySummary();
}

// 全体再描画
function renderAll() {
  renderPlayerInputs();
  renderMemberManageList();
  renderMonthlySummary();
  renderHistory();
}

// 1. 対局入力リスト描画（入力中の数値は保持）
function renderPlayerInputs() {
  const container = document.getElementById('player-inputs');
  if (!container) return;

  const initialChips = Number(document.getElementById('initial-chips').value) || 0;

  const currentInputs = {};
  container.querySelectorAll('.player-row').forEach(row => {
    const chk = row.querySelector('.participate-chk');
    const inp = row.querySelector('.final-chips-input');
    if (chk && inp) {
      currentInputs[chk.dataset.id] = {
        checked: chk.checked,
        value: inp.value
      };
    }
  });

  container.innerHTML = '';

  if (state.members.length === 0) {
    container.innerHTML = `<p class="hint" style="text-align:center; padding: 12px 0;">上の入力欄から参加メンバーを追加してください。</p>`;
    recalculateCurrentGame();
    return;
  }

  state.members.forEach(member => {
    const savedInput = currentInputs[member.id];
    const isChecked = savedInput ? savedInput.checked : true;
    const chipValue = savedInput ? savedInput.value : initialChips;

    const row = document.createElement('div');
    row.className = 'player-row';
    row.innerHTML = `
      <input type="checkbox" class="participate-chk" data-id="${member.id}" ${isChecked ? 'checked' : ''} onchange="recalculateCurrentGame()">
      <span class="player-name">${escapeHtml(member.name)}</span>
      <input type="number" class="final-chips-input" data-id="${member.id}" value="${chipValue}" step="10" min="0" oninput="recalculateCurrentGame()">
      <span class="diff-display zero" data-id="${member.id}">±0</span>
    `;
    container.appendChild(row);
  });

  recalculateCurrentGame();
}

// 初期チップ変更時
function onInitialChipsChange() {
  const initialChips = Number(document.getElementById('initial-chips').value) || 0;
  document.querySelectorAll('.final-chips-input').forEach(input => {
    input.value = initialChips;
  });
  recalculateCurrentGame();
}

// リアルタイム収支・チップ誤差計算
function recalculateCurrentGame() {
  const initialChips = Number(document.getElementById('initial-chips').value) || 0;
  const rows = document.querySelectorAll('.player-row');

  let activeCount = 0;
  let totalFinal = 0;
  let hasZero = false;

  rows.forEach(row => {
    const chk = row.querySelector('.participate-chk');
    const input = row.querySelector('.final-chips-input');
    const diffEl = row.querySelector('.diff-display');

    if (!chk.checked) {
      row.classList.add('inactive');
      input.disabled = true;
      diffEl.textContent = '-';
      diffEl.className = 'diff-display zero';
      return;
    }

    row.classList.remove('inactive');
    input.disabled = false;
    activeCount++;

    const finalVal = Number(input.value) || 0;
    totalFinal += finalVal;
    if (finalVal === 0) hasZero = true;

    const diff = finalVal - initialChips;
    diffEl.textContent = formatDiff(diff);
    diffEl.className = `diff-display ${diff > 0 ? 'plus' : diff < 0 ? 'minus' : 'zero'}`;
  });

  const expectedTotal = activeCount * initialChips;
  const gap = totalFinal - expectedTotal;
  const badge = document.getElementById('balance-badge');
  if (badge) {
    if (activeCount === 0) {
      badge.textContent = '誤差: 0';
      badge.className = 'badge';
    } else if (gap === 0) {
      badge.textContent = '誤差: 0 (OK)';
      badge.className = 'badge ok';
    } else {
      badge.textContent = `誤差: ${formatDiff(gap)}`;
      badge.className = 'badge warn';
    }
  }

  const zeroAlert = document.getElementById('zero-alert');
  if (zeroAlert) {
    if (hasZero && activeCount > 0) {
      zeroAlert.classList.remove('hidden');
    } else {
      zeroAlert.classList.add('hidden');
    }
  }
}

// メンバー追加共通処理
async function addMemberFromInput(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;

  const name = input.value.trim();
  if (!name) {
    alert('メンバー名を入力してください。');
    input.focus();
    return;
  }

  const newId = 'm_' + Date.now();
  state.members.push({ id: newId, name });
  input.value = '';

  renderAll();
  const ok = await saveCloudData();
  if (ok) {
    showToast(`「${name}」を追加して全員に共有しました`);
    const addedChipInput = document.querySelector(`.final-chips-input[data-id="${newId}"]`);
    if (addedChipInput) {
      addedChipInput.focus();
      addedChipInput.select();
    }
  }
}

// 対局を新規保存 or 上書き更新
async function saveCurrentGame() {
  const date = document.getElementById('game-date').value;
  const initialChips = Number(document.getElementById('initial-chips').value) || 0;

  if (!date) {
    alert('対局日を選択してください。');
    return;
  }

  const results = [];
  document.querySelectorAll('.player-row').forEach(row => {
    const chk = row.querySelector('.participate-chk');
    if (!chk.checked) return;

    const id = chk.dataset.id;
    const member = state.members.find(m => m.id === id);
    const finalChips = Number(row.querySelector('.final-chips-input').value) || 0;
    const diff = finalChips - initialChips;

    results.push({
      memberId: id,
      name: member ? member.name : '不明',
      finalChips,
      diff
    });
  });

  if (results.length < 2) {
    alert('2人以上の参加メンバーを追加・選択してください。');
    return;
  }

  if (editingGameId) {
    const idx = state.games.findIndex(g => g.id === editingGameId);
    if (idx !== -1) {
      state.games[idx] = {
        id: editingGameId,
        date,
        initialChips,
        results
      };
    }
  } else {
    state.games.unshift({
      id: 'g_' + Date.now(),
      date,
      initialChips,
      results
    });
  }

  state.games.sort((a, b) => b.date.localeCompare(a.date));

  const ok = await saveCloudData();
  if (ok) {
    const msg = editingGameId ? '変更を保存して全員に共有しました！' : '精算結果を保存して全員に共有しました！';
    cancelEditMode(false);
    renderAll();
    showToast(msg);
    switchTab('history');
  }
}

// 過去の対局を編集モードで開く
function editGame(gameId) {
  const game = state.games.find(g => g.id === gameId);
  if (!game) return;

  editingGameId = gameId;
  document.getElementById('game-date').value = game.date;
  document.getElementById('initial-chips').value = game.initialChips;

  const container = document.getElementById('player-inputs');
  container.innerHTML = '';

  state.members.forEach(member => {
    const record = game.results.find(r => r.memberId === member.id);
    const isChecked = Boolean(record);
    const chipValue = record ? record.finalChips : game.initialChips;

    const row = document.createElement('div');
    row.className = 'player-row';
    row.innerHTML = `
      <input type="checkbox" class="participate-chk" data-id="${member.id}" ${isChecked ? 'checked' : ''} onchange="recalculateCurrentGame()">
      <span class="player-name">${escapeHtml(member.name)}</span>
      <input type="number" class="final-chips-input" data-id="${member.id}" value="${chipValue}" step="10" min="0" oninput="recalculateCurrentGame()">
      <span class="diff-display zero" data-id="${member.id}">±0</span>
    `;
    container.appendChild(row);
  });

  recalculateCurrentGame();

  document.getElementById('edit-mode-banner').classList.remove('hidden');
  document.getElementById('save-game-btn').textContent = 'この内容で上書き保存する';
  switchTab('record');
}

// 編集モード解除
function cancelEditMode(resetInputs = true) {
  editingGameId = null;
  document.getElementById('edit-mode-banner').classList.add('hidden');
  document.getElementById('save-game-btn').textContent = 'この内容で精算・全員に共有保存';

  if (resetInputs) {
    initDates();
    const initialChips = Number(document.getElementById('initial-chips').value) || 0;
    const container = document.getElementById('player-inputs');
    container.innerHTML = '';
    renderPlayerInputs();
    document.querySelectorAll('.final-chips-input').forEach(inp => inp.value = initialChips);
    recalculateCurrentGame();
  }
}

// 2. 集計描画（月間 or 通算）
function renderMonthlySummary() {
  const container = document.getElementById('monthly-summary');
  if (!container) return;

  let targetGames = [];
  if (summaryMode === 'all') {
    targetGames = state.games;
  } else {
    const selectedMonth = document.getElementById('month-selector').value;
    targetGames = state.games.filter(g => g.date.startsWith(selectedMonth));
  }

  if (targetGames.length === 0) {
    const emptyMsg = summaryMode === 'all'
      ? '対局記録はまだありません。'
      : 'この月の対局記録はまだありません。';
    container.innerHTML = `<p class="hint" style="margin-top: 12px;">${emptyMsg}</p>`;
    return;
  }

  const totals = {};
  targetGames.forEach(game => {
    game.results.forEach(r => {
      const currentMember = state.members.find(m => m.id === r.memberId);
      const displayName = currentMember ? currentMember.name : r.name;

      if (!totals[r.memberId]) {
        totals[r.memberId] = { name: displayName, diff: 0, count: 0 };
      }
      totals[r.memberId].diff += r.diff;
      totals[r.memberId].count += 1;
    });
  });

  const sorted = Object.values(totals).sort((a, b) => b.diff - a.diff);

  const labelText = summaryMode === 'all' ? '通算対局数' : '月間対局数';
  const colTitle = summaryMode === 'all' ? '通算収支' : '月間収支';

  let html = `
    <p class="hint" style="margin-top: 12px;">${labelText}: ${targetGames.length}回</p>
    <table>
      <thead>
        <tr>
          <th>順位</th>
          <th>名前</th>
          <th class="num">参加</th>
          <th class="num">${colTitle}</th>
        </tr>
      </thead>
      <tbody>
  `;

  sorted.forEach((item, idx) => {
    const cls = item.diff > 0 ? 'plus' : item.diff < 0 ? 'minus' : 'zero';
    const rankLabel = idx === 0 ? '👑 1位' : `${idx + 1}位`;
    html += `
      <tr>
        <td>${rankLabel}</td>
        <td><strong>${escapeHtml(item.name)}</strong></td>
        <td class="num">${item.count}回</td>
        <td class="num ${cls}"><strong>${formatDiff(item.diff)}</strong></td>
      </tr>
    `;
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
}

// 3. 履歴描画（編集・LINE送信・削除ボタン付き）
function renderHistory() {
  const container = document.getElementById('history-list');
  if (!container) return;

  if (state.games.length === 0) {
    container.innerHTML = `<p class="hint">保存された対局履歴はありません。</p>`;
    return;
  }

  container.innerHTML = '';
  state.games.forEach(game => {
    const item = document.createElement('div');
    item.className = 'history-item';

    const resultsHtml = game.results.map(r => {
      const currentMember = state.members.find(m => m.id === r.memberId);
      const displayName = currentMember ? currentMember.name : r.name;
      const cls = r.diff > 0 ? 'plus' : r.diff < 0 ? 'minus' : 'zero';
      return `<span class="result-chip">${escapeHtml(displayName)}: <strong class="${cls}">${formatDiff(r.diff)}</strong> (${r.finalChips})</span>`;
    }).join('');

    item.innerHTML = `
      <div class="history-header">
        <strong>📅 ${game.date}</strong>
        <span class="history-meta">初期: ${game.initialChips}</span>
      </div>
      <div class="history-results">${resultsHtml}</div>
      <div class="history-actions">
        <button type="button" class="btn edit" onclick="editGame('${game.id}')">編集</button>
        <button type="button" class="btn line" onclick="copyForLine('${game.id}')">LINE通知用コピー</button>
        <button type="button" class="btn danger" onclick="deleteGame('${game.id}')">削除</button>
      </div>
    `;
    container.appendChild(item);
  });
}

// LINE通知用テキストコピー（グループへの報告用）
function copyForLine(gameId) {
  const game = state.games.find(g => g.id === gameId);
  if (!game) return;

  const lines = [
    `🏔️【ヒマラヤポーカー 精算結果】`,
    `📅 日付: ${game.date}`,
    `🪙 初期チップ: ${game.initialChips}`,
    `──────────────`
  ];

  const sorted = [...game.results].sort((a, b) => b.diff - a.diff);
  sorted.forEach(r => {
    const currentMember = state.members.find(m => m.id === r.memberId);
    const displayName = currentMember ? currentMember.name : r.name;
    lines.push(`${displayName}：${formatDiff(r.diff)}（最終 ${r.finalChips}）`);
  });

  if (window.location.protocol.startsWith('http')) {
    lines.push(`──────────────`);
    lines.push(`📊 集計・履歴はこちら:\n${window.location.origin}${window.location.pathname}`);
  }

  copyTextSafely(lines.join('\n'), 'LINE報告用テキストをコピーしました！');
}

// 履歴削除
async function deleteGame(gameId) {
  if (!confirm('この対局履歴を削除しますか？（全員の画面から消えます）')) return;
  state.games = state.games.filter(g => g.id !== gameId);
  renderHistory();
  const ok = await saveCloudData();
  if (ok) showToast('履歴を削除しました');
}

// 4. メンバー管理
function renderMemberManageList() {
  const list = document.getElementById('member-manage-list');
  if (!list) return;

  list.innerHTML = '';

  if (state.members.length === 0) {
    list.innerHTML = `<li class="hint">登録されているメンバーはいません。</li>`;
    return;
  }

  state.members.forEach(member => {
    const li = document.createElement('li');
    li.className = 'member-manage-item';
    li.innerHTML = `
      <input type="text" value="${escapeHtml(member.name)}" onchange="renameMember('${member.id}', this.value)">
      <button type="button" class="btn danger" onclick="removeMember('${member.id}')">削除</button>
    `;
    list.appendChild(li);
  });
}

async function renameMember(id, newName) {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const member = state.members.find(m => m.id === id);
  if (member) {
    member.name = trimmed;
    renderAll();
    const ok = await saveCloudData();
    if (ok) showToast('名前を変更して全員に共有しました');
  }
}

async function removeMember(id) {
  if (!confirm('このメンバーを削除しますか？（全員のリストから消えます）')) return;
  state.members = state.members.filter(m => m.id !== id);
  renderAll();
  const ok = await saveCloudData();
  if (ok) showToast('メンバーを削除しました');
}

// クリップボードコピー
function copyTextSafely(text, successMsg) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(() => showToast(successMsg)).catch(() => fallbackCopy(text, successMsg));
  } else {
    fallbackCopy(text, successMsg);
  }
}

function fallbackCopy(text, successMsg) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    document.execCommand('copy');
    showToast(successMsg);
  } catch (err) {
    prompt('以下をコピーしてください:', text);
  }
  document.body.removeChild(textarea);
}

// ユーティリティ
function formatDiff(num) {
  if (num > 0) return `+${num}`;
  if (num < 0) return `${num}`;
  return '±0';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2800);
}

// 初期起動＆10秒ごとの自動同期
initDates();
fetchCloudData();
setInterval(() => {
  const recordTabActive = document.getElementById('tab-record').classList.contains('active');
  if (!recordTabActive && !editingGameId) {
    fetchCloudData(false);
  }
}, 10000);