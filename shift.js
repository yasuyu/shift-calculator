let currentShifts = [];
let imagePersonName = null;
let imagePreviewUrl = '';
let imageWorkMinutes = null;

const shiftTableBody = document.getElementById('shiftTableBody');
const personNameInput = document.getElementById('personName');

const currentYear = new Date().getFullYear();
const minutesPerDay = 24 * 60;
const holidaySupplement = 50;

function timeToMinutes(value) {
    const match = value?.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function getOverlapMinutes(start, end, rule) {
    if (rule.start === null || rule.end === null) return 0;
    const overlap = (from, to) => Math.max(0, Math.min(end, to) - Math.max(start, from));
    if (rule.start < rule.end) return overlap(rule.start, rule.end);
    return overlap(0, rule.end) + overlap(rule.start, minutesPerDay);
}

function getDayRate(date) {
    if (!date) return { supplement: 0, unverified: true };
    const weekday = date.getUTCDay();
    const holidays = japaneseHolidays[date.getUTCFullYear()];
    const monthDay = `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
    const weekend = weekday === 0 || weekday === 6;
    return {
        supplement: weekend || holidays?.split(' ').includes(monthDay) ? holidaySupplement : 0,
        unverified: !weekend && !holidays
    };
}

function calculateDailyPay(start, end, rules, breakMinutes, date) {
    const days = end < start
        ? [
            { start, end: minutesPerDay, date },
            { start: 0, end, date: date && new Date(date.getTime() + minutesPerDay * 60000) }
        ]
        : [{ start, end, date }];
    const shiftTiers = [];
    for (const day of days) {
        day.rate = getDayRate(day.date);
        day.paidMinutes = day.end - day.start;
        for (const rule of rules) {
            const minutes = getOverlapMinutes(day.start, day.end, rule);
            if (minutes) shiftTiers.push({ minutes, wage: rule.wage, day });
        }
    }

    // 休憩の時刻は入力しないため、時給が低い時間帯から優先して差し引く。
    shiftTiers.sort((a, b) => (a.wage + a.day.rate.supplement) - (b.wage + b.day.rate.supplement));
    let dailyBreakRemaining = breakMinutes;
    let payMinutes = 0;
    for (const tier of shiftTiers) {
        const deducted = Math.min(tier.minutes, breakMinutes);
        breakMinutes -= deducted;
        payMinutes += (tier.minutes - deducted) * tier.wage;

        const dailyDeduction = Math.min(deducted, tier.day.paidMinutes);
        tier.day.paidMinutes -= dailyDeduction;
        dailyBreakRemaining -= dailyDeduction;
    }

    // 時給設定に重複や空白があっても、加算は日ごとの実働時間に1回だけ適用する。
    let unverified = false;
    days.sort((a, b) => a.rate.supplement - b.rate.supplement);
    for (const day of days) {
        const deducted = Math.min(day.paidMinutes, dailyBreakRemaining);
        dailyBreakRemaining -= deducted;
        const paidMinutes = day.paidMinutes - deducted;
        payMinutes += paidMinutes * day.rate.supplement;
        unverified ||= paidMinutes > 0 && day.rate.unverified;
    }
    return { payMinutes, unverified };
}

function setStatus(msg, type) {
    const box = document.getElementById('status');
    box.className = type || 'info';
    box.style.display = 'block';
    box.textContent = msg;
}

function clearStatus() {
    const box = document.getElementById('status');
    box.style.display = 'none';
    box.textContent = '';
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function parseShiftDate(value, fallbackYear) {
    const match = value.trim().normalize('NFKC')
        .match(/^(?:(\d{4})[/年-])?(\d{1,2})[/月-](\d{1,2})日?$/);
    if (!match) return null;
    const year = match[1] ? Number(match[1]) : fallbackYear;
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
        ? date : null;
}

function getShiftDuration(start, end) {
    if (start === null || end === null) return null;
    return (end - start + minutesPerDay) % minutesPerDay;
}

function getShiftIssues(shift, start, end, duration, date) {
    const issues = {};
    if ((shift.fromImage || shift.date.trim()) && !date) issues.date = '日付';

    if (start === null) issues.start = '出勤';
    if (end === null) issues.end = '退勤';
    if (!Number.isInteger(shift.break) || shift.break < 0 || (duration !== null && shift.break > duration)) {
        issues.break = '休憩';
    }
    return issues;
}

function parseWorkTime(value) {
    if (typeof value !== 'string') return null;
    const match = value.trim().normalize('NFKC').match(/^(\d{1,3}):([0-5]\d)$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function formatWorkTime(minutes) {
    return `${Math.floor(minutes / 60)}時間${minutes % 60}分`;
}

function updateTotals() {
    const totalPaySpan = document.getElementById('totalPay');
    const shiftCount = document.getElementById('shiftCount');
    const personName = imagePersonName ?? personNameInput.value.trim();

    const rules = [
        {
            start: timeToMinutes(document.getElementById('t1_start').value),
            end: timeToMinutes(document.getElementById('t1_end').value),
            wage: Number(document.getElementById('w1').value) || 0
        },
        {
            start: timeToMinutes(document.getElementById('t2_start').value),
            end: timeToMinutes(document.getElementById('t2_end').value),
            wage: Number(document.getElementById('w2').value) || 0
        },
        {
            start: timeToMinutes(document.getElementById('t3_start').value),
            end: timeToMinutes(document.getElementById('t3_end').value),
            wage: Number(document.getElementById('w3').value) || 0
        }
    ];

    let totalPayMinutes = 0;
    let totalWorked = 0;
    let importedWorked = 0;
    let reviewCount = 0;
    let missingDate = false;
    let holidayYearUnavailable = false;
    currentShifts.forEach((shift, index) => {
        const row = shiftTableBody.rows[index];
        const date = parseShiftDate(shift.date, shift.year);
        const start = timeToMinutes(shift.start);
        const end = timeToMinutes(shift.end);
        const duration = getShiftDuration(start, end);
        const issues = getShiftIssues(shift, start, end, duration, date);
        const needsReview = Object.keys(issues).length > 0;
        const review = row.querySelector('[data-review]');

        for (const input of row.querySelectorAll('[data-field]')) {
            input.setAttribute('aria-invalid', String(Boolean(issues[input.dataset.field])));
        }
        review.hidden = !needsReview;
        review.textContent = needsReview ? `${Object.values(issues).join('・')}を確認` : '';
        const payCell = row.querySelector('[data-pay]');
        if (needsReview) {
            reviewCount++;
            payCell.textContent = '—';
            return;
        }

        const { payMinutes, unverified } = calculateDailyPay(start, end, rules, shift.break, date);
        totalPayMinutes += payMinutes;
        missingDate ||= unverified && !date;
        holidayYearUnavailable ||= unverified && Boolean(date);
        totalWorked += duration - shift.break;
        if (shift.fromImage) importedWorked += duration - shift.break;
        payCell.textContent = `${Math.floor(payMinutes / 60).toLocaleString()}円`;
    });

    totalPaySpan.textContent = Math.floor(totalPayMinutes / 60).toLocaleString();
    const includedCount = currentShifts.length - reviewCount;
    const personLabel = personName ? `（${personName}さん）` : '';
    const countText = `${includedCount} シフト分の合計${personLabel}`;
    const reviewText = reviewCount ? ` ／ 確認が必要な ${reviewCount} 件は集計対象外` : '';
    shiftCount.textContent = currentShifts.length ? countText + reviewText : '';
    document.getElementById('workedTime').textContent = currentShifts.length ? `勤務時間 ${formatWorkTime(totalWorked)}` : '';

    const timeCheck = document.getElementById('workTimeCheck');
    const mismatch = imageWorkMinutes !== null && importedWorked !== imageWorkMinutes;
    timeCheck.hidden = !mismatch;
    timeCheck.textContent = mismatch
        ? `画像から取り込んだ勤務は${formatWorkTime(importedWorked)}、表の勤務時間は${formatWorkTime(imageWorkMinutes)}です。元画像と照らし合わせてください。`
        : '';
    const holidayRateCheck = document.getElementById('holidayRateCheck');
    const holidayNotes = [];
    if (missingDate) holidayNotes.push('土日祝の加算を判定するには、一覧で日付を入力してください。');
    if (holidayYearUnavailable) {
        const years = Object.keys(japaneseHolidays);
        holidayNotes.push(`祝日データは${years[0]}年から${years.at(-1)}年までです。`);
    }
    holidayRateCheck.textContent = holidayNotes.join(' ');
    holidayRateCheck.hidden = !holidayNotes.length;
    document.getElementById('payLabel').textContent = mismatch || reviewCount || holidayNotes.length
        ? '暫定支給額' : '合計支給額';
}

function renderTable() {
    const rows = currentShifts.map((shift, index) => {
        const rowNumber = index + 1;
        return `<tr role="row">
            <td class="shift-index" role="cell">${rowNumber}</td>
            <td class="shift-date" role="cell">
                <span class="shift-mobile-label" aria-hidden="true">日付</span>
                <input type="text" class="shift-date-input" data-field="date" value="${escapeHtml(shift.date)}"
                    placeholder="例 6/5" aria-label="${rowNumber}行目の日付">
            </td>
            <td class="shift-time" role="cell">
                <span class="shift-mobile-label" aria-hidden="true">出勤 〜 退勤</span>
                <div class="shift-time-inputs">
                    <input type="time" data-field="start" value="${escapeHtml(shift.start)}" aria-label="${rowNumber}行目の出勤時刻">
                    <span aria-hidden="true">〜</span>
                    <input type="time" data-field="end" value="${escapeHtml(shift.end)}" aria-label="${rowNumber}行目の退勤時刻">
                </div>
                <small class="shift-review" data-review hidden></small>
            </td>
            <td class="shift-break" role="cell">
                <span class="shift-mobile-label" aria-hidden="true">休憩（分）</span>
                <input type="number" class="break-input" data-field="break" value="${shift.break ?? ''}"
                    step="1" min="0" inputmode="numeric" aria-label="${rowNumber}行目の休憩時間（分）">
            </td>
            <td class="shift-pay" role="cell"><span class="shift-mobile-label" aria-hidden="true">日給</span><span data-pay></span></td>
            <td class="shift-action" role="cell"><button type="button" class="delete-btn" onclick="removeShift(${index})" aria-label="${rowNumber}行目を削除">削除</button></td>
        </tr>`;
    });

    shiftTableBody.innerHTML = rows.join('');
    document.getElementById('shiftEditHint').hidden = currentShifts.length === 0;
    updateTotals();
}

shiftTableBody.addEventListener('input', (event) => {
    const input = event.target;
    const field = input.dataset.field;
    if (!field) return;

    const shift = currentShifts[input.closest('tr').sectionRowIndex];
    shift[field] = field === 'break' ? (input.value === '' ? null : Number(input.value)) : input.value;
    updateTotals();
});

const inputIds = ['personName','t1_start','t1_end','w1','t2_start','t2_end','w2','t3_start','t3_end','w3'];
inputIds.forEach(id => {
    document.getElementById(id).addEventListener('input', updateTotals);
});

function addManualShift() {
    const dateInput = document.getElementById('manualDate').value.trim();
    const startInput = document.getElementById('manualStart').value.trim();
    const endInput = document.getElementById('manualEnd').value.trim();
    const breakInput = Number(document.getElementById('manualBreak').value) || 0;

    if (!startInput || !endInput) {
        alert('⚠️ 出勤時間と退勤時間は必ず入力してください！');
        return;
    }

    const date = parseShiftDate(dateInput, currentYear);
    currentShifts.push({
        date: date ? date.toISOString().slice(0, 10) : dateInput,
        year: date?.getUTCFullYear() ?? currentYear,
        start: startInput,
        end: endInput,
        break: breakInput
    });
    renderTable();

    document.getElementById('manualDate').value = '';
    document.getElementById('manualStart').value = '';
    document.getElementById('manualEnd').value = '';
    document.getElementById('manualBreak').value = '0';
}

function removeShift(index) {
    const [removed] = currentShifts.splice(index, 1);
    if (removed.fromImage && !currentShifts.some(shift => shift.fromImage)) {
        imagePersonName = null;
        imageWorkMinutes = null;
        updateImagePreview(null);
    }
    renderTable();
}

function updateImagePreview(file) {
    const preview = document.getElementById('imagePreview');
    const image = document.getElementById('previewImage');
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    imagePreviewUrl = file ? URL.createObjectURL(file) : '';
    if (imagePreviewUrl) image.src = imagePreviewUrl;
    else image.removeAttribute('src');
    preview.hidden = !imagePreviewUrl;
}

function normalizeImageTime(value) {
    if (typeof value !== 'string') return '';
    const match = value.trim().normalize('NFKC').match(/^(\d{1,2}):([0-5]\d)$/);
    if (!match || Number(match[1]) > 47) return '';
    return `${String(Number(match[1]) % 24).padStart(2, '0')}:${match[2]}`;
}

function parseImageShifts(choice, selectedRow, year) {
    if (choice?.finish_reason === 'length') {
        throw new Error('解析結果が途中で切れました。シフト表の対象範囲を絞って再試行してください。');
    }
    const result = JSON.parse(choice?.message?.content || 'null');
    if (!Array.isArray(result?.shifts)) {
        throw new SyntaxError('シフトの一覧を取得できませんでした。');
    }
    const seenDays = new Set();
    const shifts = result.shifts.map(shift => {
        if (!shift || typeof shift !== 'object' || (Array.isArray(shift) && shift.length !== 4)) {
            throw new SyntaxError('シフトの項目を取得できませんでした。');
        }
        const [dateOrDay, start, end, breakMinutes] = Array.isArray(shift)
            ? shift
            : [selectedRow ? shift.day : shift.date, shift.start, shift.end, shift.break];
        let dateText = typeof dateOrDay === 'string' ? dateOrDay.trim() : '';
        if (selectedRow) {
            const day = dateOrDay;
            if (!Number.isInteger(day) || day < 1 || day > selectedRow.days || seenDays.has(day)) {
                throw new Error('解析結果の日付に重複や誤りがありました。選択範囲を確認して再試行してください。');
            }
            seenDays.add(day);
            dateText = `${selectedRow.month}/${day}`;
        }
        const date = parseShiftDate(dateText, year);
        return {
            date: date ? date.toISOString().slice(0, 10) : dateText,
            year,
            start: normalizeImageTime(start),
            end: normalizeImageTime(end),
            break: Number.isInteger(breakMinutes) && breakMinutes >= 0 ? breakMinutes : null,
            fromImage: true
        };
    });
    if (selectedRow) shifts.sort((a, b) => a.date.localeCompare(b.date));
    return { shifts, printedMinutes: selectedRow ? null : parseWorkTime(result.workTime) };
}

async function processImageWithAPI() {
    const apiKey = document.getElementById('apiKey').value.trim();
    const selectRow = rowMode.open;
    const personName = selectRow ? '' : personNameInput.value.trim();
    const file = shiftImageInput.files[0];
    const expectedTime = document.getElementById('expectedWorkTime').value.trim();
    const expectedMinutes = parseWorkTime(expectedTime);
    const runBtn = document.getElementById('runBtn');
    const defaultButtonText = runBtn.textContent;

    clearStatus();

    if (!apiKey.startsWith('gsk_')) {
        setStatus('⚠️ 『gsk_』から始まる正しいGroq APIキーを入力してください。', 'error');
        return;
    }
    if (!file) {
        setStatus('⚠️ シフト表の画像ファイルを選択してください。', 'error');
        return;
    }
    if (!selectRow && !personName) {
        setStatus('⚠️ 対象者の名前を入力してください。', 'error');
        return;
    }
    if (expectedTime && expectedMinutes === null) {
        setStatus('シフト表の勤務時間は 54:45 のような「時間:分」で入力してください。', 'error');
        return;
    }

    try {
        runBtn.disabled = true;
        runBtn.textContent = '画像を解析中…';
        setStatus('画像をリサイズしてAIに送信しています...', 'info');

        const imageMonth = getImageMonth();
        const selectedRow = getSelectedRow(imageMonth);
        const imageUrl = selectedRow ? selectedRow.imageUrl : await resizeShiftImage(file);

        const instructions = selectedRow ? `画像には、対象者1人の勤務セルだけが日付付きで並んでいます。各枠の上の月/日と、その直下の同じ枠内だけを読み取ってください。他の枠の時刻や休憩は流用しないでください。ラベルだけがある枠は空欄です。
出力例は {"shifts":[[6,"09:15","14:45",20]]} です。各勤務は [日,出勤,退勤,休憩分] の配列です。「日」は枠の見出しの数字（1から${selectedRow.days}）で、同じ日は1回だけ出してください。` : `画像のシフト表で対象者 ${JSON.stringify(personName)} の氏名欄を探してください。一致した氏名のセルを囲む上下の罫線を右に追い、同じ行の勤務だけを読み取ってください。日付は各列の見出しを使い、画像に傾きがあれば縦の罫線をたどってください。日付の見出しが読めない場合の日付は null、名前が確認できない場合の shifts は空配列です。
出力例は {"workTime":"113:20","shifts":[["3/6","09:15","14:45",20]]} です。各勤務は [日付,出勤,退勤,休憩分] の配列で、日付は M/D です。workTime は対象者の行末の「勤務時間」の欄に印字された合計を写し、読めない場合は null にしてください。`;

        const promptText = `${instructions}

空欄、連休、有休、休み、×、斜線のセルは除外してください。勤務がある枠の上段が出勤、次の段が退勤で、その下の括弧内の数字が休憩の分数です。
- 出勤と退勤は HH:MM の時刻。32:00 のような退勤は翌朝の08:00としてください。
- 休憩分は整数です。(15) は15、(0) は0です。休憩の記載がない場合は0です。
- 時刻や休憩欄の文字が判読できない場合は、その項目に null を入れてください。隣のセルから補ったり、よくある勤務のパターンを当てはめたりしないでください。
余分な空白や改行を省いた1行の JSON オブジェクトだけを返してください。`;

        const requestBody = {
            model: 'qwen/qwen3.8-27b',
            messages: [{
                role: 'user',
                content: [
                    { type: 'text', text: promptText },
                    { type: 'image_url', image_url: { url: imageUrl } }
                ]
            }],
            response_format: { type: 'json_object' },
            reasoning_effort: 'none',
            temperature: 0.0,
            max_completion_tokens: 900
        };

        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify(requestBody)
        });

        if (!response.ok) {
            if (response.status === 429) {
                const retryAfter = Number(response.headers.get('retry-after'));
                const wait = retryAfter > 0 ? `${Math.ceil(retryAfter)}秒待って` : '少し時間をおいて';
                throw new Error(`Groq の利用上限に達しました。${wait}からもう一度解析してください。`);
            }
            let errMsg = `HTTP ${response.status}`;
            try {
                const errorData = await response.json();
                errMsg = errorData.error?.message || errMsg;
            } catch (_) { /* ignore */ }
            throw new Error(`Groq APIエラー: ${errMsg}`);
        }

        const data = await response.json();
        const { shifts: newShifts, printedMinutes } = parseImageShifts(data.choices?.[0], selectedRow, imageMonth.year);

        if (newShifts.length === 0) {
            const help = selectedRow ? '青い枠が対象者の勤務欄に合っているか確認してください。' : '名前の表記と画像の鮮明さを確認してください。';
            setStatus(`シフトが見つかりませんでした。${help}`, 'error');
            return;
        }

        if (currentShifts.length && !window.confirm('現在のシフト一覧を、今回の解析結果に置き換えますか？')) {
            setStatus('現在のシフト一覧を保持しました。', 'info');
            return;
        }

        updateImagePreview(file);
        currentShifts = newShifts;
        imagePersonName = personName;
        imageWorkMinutes = expectedMinutes ?? printedMinutes;
        renderTable();
        setStatus(`${newShifts.length} 件のシフトを読み取りました。元画像と照らし合わせて一覧を確認してください。`, 'info');

    } catch (error) {
        if (error.name === 'SyntaxError') {
            setStatus('⚠️ 解析結果を読み取れませんでした。画像を確認して再試行してください。', 'error');
        } else {
            setStatus('⚠️ エラーが発生しました。\n詳細: ' + error.message, 'error');
        }
    } finally {
        runBtn.textContent = defaultButtonText;
        runBtn.disabled = false;
    }
}

document.getElementById('runBtn').addEventListener('click', processImageWithAPI);

// 内閣府「国民の祝日」CSV。各年の月/日を祝日と休日（振替休日など）から収録。
// https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv
const japaneseHolidays = {
    1955: '1/1 1/15 3/21 4/29 5/3 5/5 9/24 11/3 11/23',
    1956: '1/1 1/15 3/21 4/29 5/3 5/5 9/23 11/3 11/23',
    1957: '1/1 1/15 3/21 4/29 5/3 5/5 9/23 11/3 11/23',
    1958: '1/1 1/15 3/21 4/29 5/3 5/5 9/23 11/3 11/23',
    1959: '1/1 1/15 3/21 4/10 4/29 5/3 5/5 9/24 11/3 11/23',
    1960: '1/1 1/15 3/20 4/29 5/3 5/5 9/23 11/3 11/23',
    1961: '1/1 1/15 3/21 4/29 5/3 5/5 9/23 11/3 11/23',
    1962: '1/1 1/15 3/21 4/29 5/3 5/5 9/23 11/3 11/23',
    1963: '1/1 1/15 3/21 4/29 5/3 5/5 9/24 11/3 11/23',
    1964: '1/1 1/15 3/20 4/29 5/3 5/5 9/23 11/3 11/23',
    1965: '1/1 1/15 3/21 4/29 5/3 5/5 9/23 11/3 11/23',
    1966: '1/1 1/15 3/21 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1967: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/24 10/10 11/3 11/23',
    1968: '1/1 1/15 2/11 3/20 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1969: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1970: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1971: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/24 10/10 11/3 11/23',
    1972: '1/1 1/15 2/11 3/20 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1973: '1/1 1/15 2/11 3/21 4/29 4/30 5/3 5/5 9/15 9/23 9/24 10/10 11/3 11/23',
    1974: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 5/6 9/15 9/16 9/23 10/10 11/3 11/4 11/23',
    1975: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/24 10/10 11/3 11/23 11/24',
    1976: '1/1 1/15 2/11 3/20 4/29 5/3 5/5 9/15 9/23 10/10 10/11 11/3 11/23',
    1977: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1978: '1/1 1/2 1/15 1/16 2/11 3/21 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1979: '1/1 1/15 2/11 2/12 3/21 4/29 4/30 5/3 5/5 9/15 9/24 10/10 11/3 11/23',
    1980: '1/1 1/15 2/11 3/20 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23 11/24',
    1981: '1/1 1/15 2/11 3/21 4/29 5/3 5/4 5/5 9/15 9/23 10/10 11/3 11/23',
    1982: '1/1 1/15 2/11 3/21 3/22 4/29 5/3 5/5 9/15 9/23 10/10 10/11 11/3 11/23',
    1983: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23',
    1984: '1/1 1/2 1/15 1/16 2/11 3/20 4/29 4/30 5/3 5/5 9/15 9/23 9/24 10/10 11/3 11/23',
    1985: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 5/6 9/15 9/16 9/23 10/10 11/3 11/4 11/23',
    1986: '1/1 1/15 2/11 3/21 4/29 5/3 5/5 9/15 9/23 10/10 11/3 11/23 11/24',
    1987: '1/1 1/15 2/11 3/21 4/29 5/3 5/4 5/5 9/15 9/23 10/10 11/3 11/23',
    1988: '1/1 1/15 2/11 3/20 3/21 4/29 5/3 5/4 5/5 9/15 9/23 10/10 11/3 11/23',
    1989: '1/1 1/2 1/15 1/16 2/11 2/24 3/21 4/29 5/3 5/4 5/5 9/15 9/23 10/10 11/3 11/23 12/23',
    1990: '1/1 1/15 2/11 2/12 3/21 4/29 4/30 5/3 5/4 5/5 9/15 9/23 9/24 10/10 11/3 11/12 11/23 12/23 12/24',
    1991: '1/1 1/15 2/11 3/21 4/29 5/3 5/4 5/5 5/6 9/15 9/16 9/23 10/10 11/3 11/4 11/23 12/23',
    1992: '1/1 1/15 2/11 3/20 4/29 5/3 5/4 5/5 9/15 9/23 10/10 11/3 11/23 12/23',
    1993: '1/1 1/15 2/11 3/20 4/29 5/3 5/4 5/5 6/9 9/15 9/23 10/10 10/11 11/3 11/23 12/23',
    1994: '1/1 1/15 2/11 3/21 4/29 5/3 5/4 5/5 9/15 9/23 10/10 11/3 11/23 12/23',
    1995: '1/1 1/2 1/15 1/16 2/11 3/21 4/29 5/3 5/4 5/5 9/15 9/23 10/10 11/3 11/23 12/23',
    1996: '1/1 1/15 2/11 2/12 3/20 4/29 5/3 5/4 5/5 5/6 7/20 9/15 9/16 9/23 10/10 11/3 11/4 11/23 12/23',
    1997: '1/1 1/15 2/11 3/20 4/29 5/3 5/5 7/20 7/21 9/15 9/23 10/10 11/3 11/23 11/24 12/23',
    1998: '1/1 1/15 2/11 3/21 4/29 5/3 5/4 5/5 7/20 9/15 9/23 10/10 11/3 11/23 12/23',
    1999: '1/1 1/15 2/11 3/21 3/22 4/29 5/3 5/4 5/5 7/20 9/15 9/23 10/10 10/11 11/3 11/23 12/23',
    2000: '1/1 1/10 2/11 3/20 4/29 5/3 5/4 5/5 7/20 9/15 9/23 10/9 11/3 11/23 12/23',
    2001: '1/1 1/8 2/11 2/12 3/20 4/29 4/30 5/3 5/4 5/5 7/20 9/15 9/23 9/24 10/8 11/3 11/23 12/23 12/24',
    2002: '1/1 1/14 2/11 3/21 4/29 5/3 5/4 5/5 5/6 7/20 9/15 9/16 9/23 10/14 11/3 11/4 11/23 12/23',
    2003: '1/1 1/13 2/11 3/21 4/29 5/3 5/5 7/21 9/15 9/23 10/13 11/3 11/23 11/24 12/23',
    2004: '1/1 1/12 2/11 3/20 4/29 5/3 5/4 5/5 7/19 9/20 9/23 10/11 11/3 11/23 12/23',
    2005: '1/1 1/10 2/11 3/20 3/21 4/29 5/3 5/4 5/5 7/18 9/19 9/23 10/10 11/3 11/23 12/23',
    2006: '1/1 1/2 1/9 2/11 3/21 4/29 5/3 5/4 5/5 7/17 9/18 9/23 10/9 11/3 11/23 12/23',
    2007: '1/1 1/8 2/11 2/12 3/21 4/29 4/30 5/3 5/4 5/5 7/16 9/17 9/23 9/24 10/8 11/3 11/23 12/23 12/24',
    2008: '1/1 1/14 2/11 3/20 4/29 5/3 5/4 5/5 5/6 7/21 9/15 9/23 10/13 11/3 11/23 11/24 12/23',
    2009: '1/1 1/12 2/11 3/20 4/29 5/3 5/4 5/5 5/6 7/20 9/21 9/22 9/23 10/12 11/3 11/23 12/23',
    2010: '1/1 1/11 2/11 3/21 3/22 4/29 5/3 5/4 5/5 7/19 9/20 9/23 10/11 11/3 11/23 12/23',
    2011: '1/1 1/10 2/11 3/21 4/29 5/3 5/4 5/5 7/18 9/19 9/23 10/10 11/3 11/23 12/23',
    2012: '1/1 1/2 1/9 2/11 3/20 4/29 4/30 5/3 5/4 5/5 7/16 9/17 9/22 10/8 11/3 11/23 12/23 12/24',
    2013: '1/1 1/14 2/11 3/20 4/29 5/3 5/4 5/5 5/6 7/15 9/16 9/23 10/14 11/3 11/4 11/23 12/23',
    2014: '1/1 1/13 2/11 3/21 4/29 5/3 5/4 5/5 5/6 7/21 9/15 9/23 10/13 11/3 11/23 11/24 12/23',
    2015: '1/1 1/12 2/11 3/21 4/29 5/3 5/4 5/5 5/6 7/20 9/21 9/22 9/23 10/12 11/3 11/23 12/23',
    2016: '1/1 1/11 2/11 3/20 3/21 4/29 5/3 5/4 5/5 7/18 8/11 9/19 9/22 10/10 11/3 11/23 12/23',
    2017: '1/1 1/2 1/9 2/11 3/20 4/29 5/3 5/4 5/5 7/17 8/11 9/18 9/23 10/9 11/3 11/23 12/23',
    2018: '1/1 1/8 2/11 2/12 3/21 4/29 4/30 5/3 5/4 5/5 7/16 8/11 9/17 9/23 9/24 10/8 11/3 11/23 12/23 12/24',
    2019: '1/1 1/14 2/11 3/21 4/29 4/30 5/1 5/2 5/3 5/4 5/5 5/6 7/15 8/11 8/12 9/16 9/23 10/14 10/22 11/3 11/4 11/23',
    2020: '1/1 1/13 2/11 2/23 2/24 3/20 4/29 5/3 5/4 5/5 5/6 7/23 7/24 8/10 9/21 9/22 11/3 11/23',
    2021: '1/1 1/11 2/11 2/23 3/20 4/29 5/3 5/4 5/5 7/22 7/23 8/8 8/9 9/20 9/23 11/3 11/23',
    2022: '1/1 1/10 2/11 2/23 3/21 4/29 5/3 5/4 5/5 7/18 8/11 9/19 9/23 10/10 11/3 11/23',
    2023: '1/1 1/2 1/9 2/11 2/23 3/21 4/29 5/3 5/4 5/5 7/17 8/11 9/18 9/23 10/9 11/3 11/23',
    2024: '1/1 1/8 2/11 2/12 2/23 3/20 4/29 5/3 5/4 5/5 5/6 7/15 8/11 8/12 9/16 9/22 9/23 10/14 11/3 11/4 11/23',
    2025: '1/1 1/13 2/11 2/23 2/24 3/20 4/29 5/3 5/4 5/5 5/6 7/21 8/11 9/15 9/23 10/13 11/3 11/23 11/24',
    2026: '1/1 1/12 2/11 2/23 3/20 4/29 5/3 5/4 5/5 5/6 7/20 8/11 9/21 9/22 9/23 10/12 11/3 11/23',
    2027: '1/1 1/11 2/11 2/23 3/21 3/22 4/29 5/3 5/4 5/5 7/19 8/11 9/20 9/23 10/11 11/3 11/23',
};
