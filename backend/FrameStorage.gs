const FRAME_STORAGE_ = {
  folderName: 'CUSTOM_FRAMES',
  sheetName: 'DATA_FRAMES',
  headers: ['Frame ID', 'Nama Frame', 'ID File Drive', 'Slot Foto JSON', 'Warna Aksen', 'Font', 'Dibuat']
};

function handleFrameAction_(action, payload) {
  if (action === 'saveFrame') return handleSaveFrame_(payload);
  if (action === 'listFrames') return handleListFrames_(payload);
  if (action === 'getFrame') return handleGetFrame_(payload);
  if (action === 'deleteFrame') return handleDeleteFrame_(payload);
  return null;
}

function handleSaveFrame_(payload) {
  const frameId = validateFrameId_(payload.frame_id);
  const name = sanitizeFrameName_(payload.name);
  const imageBase64 = String(payload.image_base64 || '');
  if (!imageBase64 || imageBase64.length > 11200000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
    throw new Error('Data PNG frame kosong, tidak valid, atau melebihi batas 8 MB.');
  }
  const slots = validateFrameSlots_(payload.slots);
  const bytes = Utilities.base64Decode(imageBase64);
  if (bytes.length > 8 * 1024 * 1024) {
    throw new Error('Ukuran PNG frame melebihi batas 8 MB.');
  }

  const rootFolder = getOrCreateRootFolder_(payload.root_folder_id);
  const spreadsheet = getOrCreateSpreadsheet_(payload.spreadsheet_id, rootFolder);
  const sheet = getOrCreateFrameSheet_(spreadsheet);
  const existing = findFrameRow_(sheet, frameId);
  if (existing) {
    return jsonOut_({ ok: true, id: frameId, already_exists: true });
  }

  const folder = getOrCreateSubFolder_(rootFolder, FRAME_STORAGE_.folderName);
  const file = folder.createFile(Utilities.newBlob(bytes, 'image/png', frameId + '.png'));
  try {
    sheet.appendRow([
      frameId,
      name,
      file.getId(),
      JSON.stringify(slots),
      sanitizeFrameName_(payload.accent || '#ddd'),
      sanitizeFrameName_(payload.font || 'Fredoka'),
      new Date()
    ]);
  } catch (err) {
    file.setTrashed(true);
    throw err;
  }

  return jsonOut_({ ok: true, id: frameId, name: name });
}

function handleListFrames_(payload) {
  const sheet = getOrCreateFrameSheet_(getOrCreateSpreadsheet_(
    payload.spreadsheet_id,
    getOrCreateRootFolder_(payload.root_folder_id)
  ));
  const lastRow = sheet.getLastRow();
  const frames = [];
  if (lastRow > 1) {
    const rows = sheet.getRange(2, 1, lastRow - 1, FRAME_STORAGE_.headers.length).getValues();
    rows.forEach(function (row) {
      if (!row[0]) return;
      frames.push({
        id: String(row[0]),
        name: String(row[1] || ''),
        slots: JSON.parse(String(row[3] || '[]')),
        accent: String(row[4] || '#ddd'),
        font: String(row[5] || 'Fredoka')
      });
    });
  }
  return jsonOut_({ ok: true, frames: frames });
}

function handleGetFrame_(payload) {
  const frameId = validateFrameId_(payload.frame_id);
  const sheet = getOrCreateFrameSheet_(getOrCreateSpreadsheet_(
    payload.spreadsheet_id,
    getOrCreateRootFolder_(payload.root_folder_id)
  ));
  const row = findFrameRow_(sheet, frameId);
  if (!row) throw new Error('Frame tidak ditemukan: ' + frameId);

  const file = DriveApp.getFileById(String(row.values[2]));
  return jsonOut_({
    ok: true,
    id: frameId,
    image_base64: Utilities.base64Encode(file.getBlob().getBytes())
  });
}

function handleDeleteFrame_(payload) {
  const frameId = validateFrameId_(payload.frame_id);
  const sheet = getOrCreateFrameSheet_(getOrCreateSpreadsheet_(
    payload.spreadsheet_id,
    getOrCreateRootFolder_(payload.root_folder_id)
  ));
  const row = findFrameRow_(sheet, frameId);
  if (!row) throw new Error('Frame tidak ditemukan: ' + frameId);

  DriveApp.getFileById(String(row.values[2])).setTrashed(true);
  sheet.deleteRow(row.rowNumber);
  return jsonOut_({ ok: true, id: frameId });
}

function getOrCreateFrameSheet_(spreadsheet) {
  let sheet = spreadsheet.getSheetByName(FRAME_STORAGE_.sheetName);
  if (!sheet) sheet = spreadsheet.insertSheet(FRAME_STORAGE_.sheetName);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(FRAME_STORAGE_.headers);
    sheet.getRange(1, 1, 1, FRAME_STORAGE_.headers.length)
      .setFontWeight('bold')
      .setBackground('#4A3222')
      .setFontColor('#FFF9F2');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function findFrameRow_(sheet, frameId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === frameId) {
      const rowNumber = i + 2;
      return {
        values: sheet.getRange(rowNumber, 1, 1, FRAME_STORAGE_.headers.length).getValues()[0],
        rowNumber: rowNumber
      };
    }
  }
  return null;
}

function validateFrameId_(value) {
  const frameId = String(value || '');
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(frameId)) throw new Error('ID frame tidak valid.');
  return frameId;
}

function sanitizeFrameName_(value) {
  const clean = String(value || '')
    .replace(/[^A-Za-z0-9 _().#-]/g, '')
    .trim()
    .slice(0, 80);
  return clean || 'Frame';
}

function validateFrameSlots_(value) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new Error('Frame harus memiliki tepat 3 area foto.');
  }
  return value.map(function (slot) {
    const clean = {
      x: Number(slot && slot.x),
      y: Number(slot && slot.y),
      w: Number(slot && slot.w),
      h: Number(slot && slot.h)
    };
    if (!isFinite(clean.x) || !isFinite(clean.y) || !isFinite(clean.w) || !isFinite(clean.h) ||
        clean.x < 0 || clean.y < 0 || clean.w <= 0 || clean.h <= 0 ||
        clean.x + clean.w > 600 || clean.y + clean.h > 1800) {
      throw new Error('Ukuran area foto frame tidak valid.');
    }
    return clean;
  });
}
