// データ保存用キー
const STORAGE_KEY = 'himalaya_poker_data_v1';

// アプリ状態（初期メンバーは空）
let state = {
  members: [],
  games: []
};

// LocalStorageから読み込み
function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.members) && Array.isArray(parsed.games)) {
        state = parsed;
      }
    }
  } catch (e) {
    console.error('データ読み込みエラー', e);
  }
}

// LocalStorageへ保存
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.error('データ保存エラー', e);
  }
}

// URLパラメータ（LINE共有リンク）からのデータ取り込み
function checkUrlShareData() {
  try {
    const params = new URLSearchParams(window.location.search);
    const shared = params.get('share');
    if (!shared) return;

    const decoded = JSON.parse(decodeURIComponent(escape(atob(shared))));
    if (decoded && decoded.date && Array.isArray(decoded.results)) {
      const exists = state.games.some(g => g.id === decoded.id);
      if (!exists) {
        if (confirm(`${decoded.date} の共有された対局データを履歴に取り込みますか？`)) {
          state.games.unshift(decoded);
          saveState();
          showToast('共有データを取り込みました！');
        }
      }
    }
    window.history.replaceState({}, document.title, window.location.pathname);
  } catch (e) {
    console.error('共有データの解析に失敗しました', e);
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

// 全体再描画
function renderAll() {
  renderPlayerInputs();
  renderMemberManageList();
  renderMonthlySummary();
  renderHistory();
}

// 1. 対局入力リスト描画（既存入力値を保持しつつメンバーを追加・反映）
function renderPlayerInputs() {
  const container = document.getElementById('player-inputs');
  if (!container) return;

  const initialChips = Number(document.getElementById('initial-chips').value) || 0;

  // すでに画面に入力中のチップ数と参加チェック状態を退避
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

  // チップ合計誤差チェック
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

  // 0チップ精算アラート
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
function addMemberFromInput(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;

  const name = input.value.trim();
  if (!name) {
    alert('メンバー名を入力してください。');
    input.focus();
    return;
  }

  const newId = 'm_' + Date.now();
  state.members.push({
    id: newId,
    name
  });

  input.value = '';
  saveState();
  renderAll();
  showToast(`「${name}」を追加しました`);

  // 追加したメンバーの最終持ちチップ入力欄にフォーカス
  const addedChipInput = document.querySelector(`.final-chips-input[data-id="${newId}"]`);
  if (addedChipInput) {
    addedChipInput.focus();
    addedChipInput.select();
  }
}

// 対局を保存
function saveCurrentGame() {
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

  const gameRecord = {
    id: 'g_' + Date.now(),
    date,
    initialChips,
    results
  };

  state.games.unshift(gameRecord);
  saveState();
  showToast('精算結果を保存しました！');

  switchTab('history');
}

// 2. 月間集計描画
function renderMonthlySummary() {
  const selectedMonth = document.getElementById('month-selector').value;
  const container = document.getElementById('monthly-summary');
  if (!container) return;

  const filteredGames = state.games.filter(g => g.date.startsWith(selectedMonth));

  if (filteredGames.length === 0) {
    container.innerHTML = `<p class="hint">この月の対局記録はまだありません。</p>`;
    return;
  }

  const totals = {};
  filteredGames.forEach(game => {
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

  let html = `
    <p class="hint">対局数: ${filteredGames.length}回</p>
    <table>
      <thead>
        <tr>
          <th>順位</th>
          <th>名前</th>
          <th class="num">参加</th>
          <th class="num">月間収支</th>
        </tr>
      </thead>
      <tbody>
  `;

  sorted.forEach((item, idx) => {
    const cls = item.diff > 0 ? 'plus' : item.diff < 0 ? 'minus' : 'zero';
    html += `
      <tr>
        <td>${idx + 1}位</td>
        <td><strong>${escapeHtml(item.name)}</strong></td>
        <td class="num">${item.count}回</td>
        <td class="num ${cls}"><strong>${formatDiff(item.diff)}</strong></td>
      </tr>
    `;
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
}

// 3. 履歴描画 & LINE共有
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
      const cls = r.diff > 0 ? 'plus' : r.diff < 0 ? 'minus' : 'zero';
      return `<span class="result-chip">${escapeHtml(r.name)}: <strong class="${cls}">${formatDiff(r.diff)}</strong> (${r.finalChips})</span>`;
    }).join('');

    item.innerHTML = `
      <div class="history-header">
        <strong>📅 ${game.date}</strong>
        <span class="history-meta">初期: ${game.initialChips}</span>
      </div>
      <div class="history-results">${resultsHtml}</div>
      <div class="history-actions">
        <button type="button" class="btn line" onclick="copyForLine('${game.id}')">LINE用コピー</button>
        <button type="button" class="btn danger" onclick="deleteGame('${game.id}')">削除</button>
      </div>
    `;
    container.appendChild(item);
  });
}

// LINE共有用テキスト生成＆コピー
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
    lines.push(`${r.name}：${formatDiff(r.diff)}（最終 ${r.finalChips}）`);
  });

  if (window.location.protocol.startsWith('http')) {
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(game))));
    const shareUrl = `${window.location.origin}${window.location.pathname}?share=${encoded}`;
    lines.push(`──────────────`);
    lines.push(`📲 アプリに取り込む:\n${shareUrl}`);
  }

  const text = lines.join('\n');
  copyTextSafely(text, 'LINE用テキストをコピーしました！LINEに貼り付けてください');
}

// 履歴削除
function deleteGame(gameId) {
  if (!confirm('この対局履歴を削除しますか？')) return;
  state.games = state.games.filter(g => g.id !== gameId);
  saveState();
  renderHistory();
  showToast('履歴を削除しました');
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

function renameMember(id, newName) {
  const trimmed = newName.trim();
  if (!trimmed) return;
  const member = state.members.find(m => m.id === id);
  if (member) {
    member.name = trimmed;
    saveState();
    renderPlayerInputs();
    showToast('名前を変更しました');
  }
}

function removeMember(id) {
  if (!confirm('このメンバーを削除しますか？')) return;
  state.members = state.members.filter(m => m.id !== id);
  saveState();
  renderAll();
  showToast('メンバーを削除しました');
}

// データバックアップ（共有・引き継ぎ用）
function exportAllData() {
  const json = JSON.stringify(state);
  copyTextSafely(json, '全データをコピーしました！友達に送れます');
}

function importAllData() {
  const raw = prompt('コピーしたバックアップデータを貼り付けてください（現在のデータは上書きされます）:');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.members) && Array.isArray(parsed.games)) {
      state = parsed;
      saveState();
      renderAll();
      showToast('データを復元しました！');
    } else {
      alert('データ形式が正しくありません。');
    }
  } catch (e) {
    alert('データの読み込みに失敗しました。');
  }
}

// ローカルファイル(file://)でも確実に動くクリップボードコピー関数
function copyTextSafely(text, successMsg) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(() => {
      showToast(successMsg);
    }).catch(() => {
      fallbackCopy(text, successMsg);
    });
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

// 即時初期化実行
loadState();
checkUrlShareData();
initDates();
renderAll();