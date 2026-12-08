import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { INITIAL_POLES, INITIAL_SPANS, INITIAL_SPKS } from './src/data/initialPoles.js';
import { PoleData, CableSpan, MaintenanceWorkOrder, InspectionRecord, UserAccount, RowTreeInspection, KmzUploadHistoryRecord } from './src/types/index.js';
import { analyzePoleDataWithGemini, askGeminiAiAssistant } from './src/server/geminiService.js';
import { getClearanceStatus } from './src/utils/kmzParser.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

app.use(express.json({ limit: '50mb' }));

// Enable CORS for cross-platform access (Google AI Studio ⇄ Vercel)
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Path to immutable default Master Data (TITIK TIANG BGL.kml) & mutable active master state
const MASTER_DATA_PATH = path.join(__dirname, 'src/data/masterPoles.json');
const ACTIVE_MASTER_PATH = path.join(__dirname, 'src/data/activeMasterState.json');
const DEFAULT_MASTER_NAME = 'TITIK TIANG BGL.kml';
const DEFAULT_MASTER_NOTES = 'Data Master Resmi PLN ULP Baguala (Google Earth Pro)';

interface LoadedMasterState {
  poles: PoleData[];
  spans: CableSpan[];
  masterName: string;
  masterCleared: boolean;
  masterNotes: string;
}

function loadDefaultMasterData(): LoadedMasterState {
  try {
    if (fs.existsSync(MASTER_DATA_PATH)) {
      const raw = fs.readFileSync(MASTER_DATA_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.poles) && parsed.poles.length > 0) {
        return {
          poles: parsed.poles as PoleData[],
          spans: (parsed.spans || []) as CableSpan[],
          masterName:
            typeof parsed.masterName === 'string' && parsed.masterName.trim()
              ? parsed.masterName.trim()
              : DEFAULT_MASTER_NAME,
          masterCleared: false,
          masterNotes:
            typeof parsed.masterNotes === 'string' && parsed.masterNotes.trim()
              ? parsed.masterNotes.trim()
              : DEFAULT_MASTER_NOTES
        };
      }
    }
  } catch (err) {
    console.error('[MasterData] Error reading default master file:', err);
  }
  return {
    poles: [...INITIAL_POLES],
    spans: [...INITIAL_SPANS],
    masterName: DEFAULT_MASTER_NAME,
    masterCleared: false,
    masterNotes: DEFAULT_MASTER_NOTES
  };
}

function loadMasterData(): LoadedMasterState {
  try {
    if (fs.existsSync(ACTIVE_MASTER_PATH)) {
      const raw = fs.readFileSync(ACTIVE_MASTER_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed.masterCleared === true) {
        console.log('[MasterData] Active master state is cleared (empty).');
        return {
          poles: Array.isArray(parsed.poles) ? (parsed.poles as PoleData[]) : [],
          spans: Array.isArray(parsed.spans) ? (parsed.spans as CableSpan[]) : [],
          masterName: typeof parsed.masterName === 'string' ? parsed.masterName : '',
          masterCleared: true,
          masterNotes: typeof parsed.masterNotes === 'string' ? parsed.masterNotes : ''
        };
      }
      if (Array.isArray(parsed.poles)) {
        console.log(
          `[MasterData] Loaded ${parsed.poles.length} poles and ${parsed.spans?.length || 0} spans from ${ACTIVE_MASTER_PATH}`
        );
        return {
          poles: parsed.poles as PoleData[],
          spans: (parsed.spans || []) as CableSpan[],
          masterName:
            typeof parsed.masterName === 'string' && parsed.masterName.trim()
              ? parsed.masterName.trim()
              : DEFAULT_MASTER_NAME,
          masterCleared: false,
          masterNotes:
            typeof parsed.masterNotes === 'string'
              ? parsed.masterNotes
              : DEFAULT_MASTER_NOTES
        };
      }
    }
  } catch (err) {
    console.error('[MasterData] Error reading active master state file:', err);
  }
  const fallback = loadDefaultMasterData();
  console.log(
    `[MasterData] Loaded ${fallback.poles.length} default master poles and ${fallback.spans.length} spans`
  );
  return fallback;
}

// Persistent Database for PLN ULP Baguala System
const initialData = loadMasterData();
let polesDatabase: PoleData[] = initialData.poles;
let spansDatabase: CableSpan[] = initialData.spans;
let currentMasterName: string = initialData.masterName;
let isMasterCleared: boolean = initialData.masterCleared;
let currentMasterNotes: string = initialData.masterNotes;
let spksDatabase: MaintenanceWorkOrder[] = [...INITIAL_SPKS];

function saveMasterData() {
  try {
    const dataToSave = {
      masterName: currentMasterName,
      masterCleared: isMasterCleared,
      masterNotes: currentMasterNotes,
      source: 'Google Earth Pro PLN ULP Baguala',
      lastUpdated: new Date().toISOString(),
      polesCount: polesDatabase.length,
      spansCount: spansDatabase.length,
      poles: polesDatabase,
      spans: spansDatabase
    };
    fs.writeFileSync(ACTIVE_MASTER_PATH, JSON.stringify(dataToSave, null, 2), 'utf-8');
    console.log(
      `[MasterData] Persisted ${polesDatabase.length} poles (master="${currentMasterName}", cleared=${isMasterCleared}) to ${ACTIVE_MASTER_PATH}`
    );
  } catch (err) {
    console.error('[MasterData] Error writing active master state file:', err);
  }
}

// Persistent Users Database for GROW PLN System
const USERS_DATA_PATH = path.join(__dirname, 'src/data/usersData.json');

const INITIAL_USERS: UserAccount[] = [
  {
    id: 'USR-9925045ZY',
    userId: '9925045ZY',
    name: 'Administrator ULP Baguala',
    role: 'Administrator',
    password: 'admin123',
    unit: 'ULP Baguala',
    email: 'fikiilham56@gmail.com',
    status: 'Aktif',
    createdAt: '2026-01-01',
    lastLogin: '2026-10-15'
  },
  {
    id: 'USR-ROW-001',
    userId: 'petugasrow',
    name: 'Petugas ROW Lapangan',
    role: 'Petugas ROW',
    password: 'petugasrow123',
    unit: 'ULP Baguala',
    email: 'petugasrow@baguala.pln.co.id',
    status: 'Aktif',
    createdAt: '2026-03-01'
  }
];

function loadUsersData(): UserAccount[] {
  try {
    if (fs.existsSync(USERS_DATA_PATH)) {
      const raw = fs.readFileSync(USERS_DATA_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const list = parsed.map((u: UserAccount) => {
          if ((u.role as string) === 'Supervisor Teknik') {
            return { ...u, role: 'Team Leader Teknik' as const };
          }
          return u;
        });
        // Hanya pastikan akun Administrator utama (9925045ZY) selalu ada;
        // jangan menambahkan ulang akun lain yang sudah dihapus oleh admin.
        const primaryAdmin = INITIAL_USERS[0];
        if (!list.some((u: UserAccount) => u.userId.toUpperCase() === primaryAdmin.userId.toUpperCase())) {
          list.unshift(primaryAdmin);
        }
        return list;
      }
    }
  } catch (err) {
    console.error('[Users] Error reading users file:', err);
  }
  return [...INITIAL_USERS];
}

function saveUsersData() {
  try {
    fs.writeFileSync(USERS_DATA_PATH, JSON.stringify(usersDatabase, null, 2), 'utf-8');
  } catch (err) {
    console.error('[Users] Error writing users file:', err);
  }
}

let usersDatabase: UserAccount[] = loadUsersData();

// Persistent ROW Trees & Upload History Databases
const ROW_TREES_DATA_PATH = path.join(__dirname, 'src/data/rowTreesData.json');
const KMZ_HISTORY_DATA_PATH = path.join(__dirname, 'src/data/kmzHistoryData.json');

function loadJsonArrayFile<T>(filePath: string): T[] {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as T[];
    }
  } catch (err) {
    console.error(`[Storage] Error reading ${filePath}:`, err);
  }
  return [];
}

function saveJsonArrayFile(filePath: string, list: unknown[]) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.error(`[Storage] Error writing ${filePath}:`, err);
  }
}

let rowTreesDatabase: RowTreeInspection[] = loadJsonArrayFile<RowTreeInspection>(ROW_TREES_DATA_PATH);
let kmzHistoryDatabase: KmzUploadHistoryRecord[] = loadJsonArrayFile<KmzUploadHistoryRecord>(KMZ_HISTORY_DATA_PATH);

// API Routes
app.get('/api/poles', (req, res) => {
  res.json({
    poles: polesDatabase,
    spans: spansDatabase,
    masterName: currentMasterName,
    masterCleared: isMasterCleared,
    masterNotes: currentMasterNotes,
    isMasterData: !isMasterCleared
  });
});

app.get('/api/master/info', (req, res) => {
  res.json({
    masterName: currentMasterName,
    masterCleared: isMasterCleared,
    masterNotes: currentMasterNotes,
    polesCount: polesDatabase.length,
    spansCount: spansDatabase.length,
    lastUpdated: new Date().toISOString()
  });
});

app.put('/api/master', (req, res) => {
  const { masterName, masterNotes } = req.body || {};
  if (typeof masterName === 'string') {
    const trimmedName = masterName.trim();
    if (!trimmedName) {
      return res.status(400).json({ error: 'Nama master data tidak boleh kosong' });
    }
    currentMasterName = trimmedName;
    isMasterCleared = false;
  }
  if (typeof masterNotes === 'string') {
    currentMasterNotes = masterNotes.trim();
  }
  saveMasterData();
  res.json({
    success: true,
    masterName: currentMasterName,
    masterCleared: isMasterCleared,
    masterNotes: currentMasterNotes,
    polesCount: polesDatabase.length,
    spansCount: spansDatabase.length,
    message: `Master data "${currentMasterName}" berhasil diperbarui.`
  });
});

app.delete('/api/master', (req, res) => {
  polesDatabase = [];
  spansDatabase = [];
  currentMasterName = '';
  currentMasterNotes = '';
  isMasterCleared = true;
  saveMasterData();
  res.json({
    success: true,
    masterName: '',
    masterCleared: true,
    polesCount: 0,
    spansCount: 0,
    message: 'Master data berhasil dihapus dari dashboard.'
  });
});

app.post('/api/master/restore', (req, res) => {
  const resetToDefault = Boolean(req.body?.resetToDefault);
  const reloaded = resetToDefault || isMasterCleared ? loadDefaultMasterData() : loadMasterData();
  polesDatabase = reloaded.poles;
  spansDatabase = reloaded.spans;
  currentMasterName = reloaded.masterName || DEFAULT_MASTER_NAME;
  currentMasterNotes = reloaded.masterNotes || DEFAULT_MASTER_NOTES;
  isMasterCleared = false;
  saveMasterData();
  res.json({
    success: true,
    message: `Master data ${currentMasterName} berhasil dimuat ulang.`,
    masterName: currentMasterName,
    masterCleared: false,
    masterNotes: currentMasterNotes,
    poles: polesDatabase,
    spans: spansDatabase,
    polesCount: polesDatabase.length,
    spansCount: spansDatabase.length
  });
});

app.post('/api/poles', (req, res) => {
  const newPole = req.body as PoleData;
  if (!newPole.id) {
    return res.status(400).json({ error: 'ID tiang wajib diisi' });
  }
  polesDatabase.unshift(newPole);
  saveMasterData();
  res.status(201).json({ success: true, pole: newPole });
});

app.post('/api/poles/bulk-import', (req, res) => {
  const { poles, spans, replaceExisting, masterName, fileName, notes } = req.body;
  if (!Array.isArray(poles)) {
    return res.status(400).json({ error: 'Data poles harus berupa array' });
  }

  const incomingName = typeof masterName === 'string' && masterName.trim()
    ? masterName.trim()
    : typeof fileName === 'string' && fileName.trim()
      ? fileName.trim()
      : '';

  if (replaceExisting) {
    polesDatabase = [...poles];
    spansDatabase = Array.isArray(spans) ? [...spans] : [];
    currentMasterName = incomingName || currentMasterName || DEFAULT_MASTER_NAME;
    currentMasterNotes = typeof notes === 'string' ? notes.trim() : '';
    isMasterCleared = false;
  } else {
    // Merge avoiding exact ID duplicates
    const existingIds = new Set(polesDatabase.map(p => p.id));
    const uniqueNewPoles = poles.filter((p: PoleData) => !existingIds.has(p.id));
    polesDatabase = [...uniqueNewPoles, ...polesDatabase];
    if (Array.isArray(spans)) {
      spansDatabase = [...spans, ...spansDatabase];
    }
    if (isMasterCleared && polesDatabase.length > 0) {
      isMasterCleared = false;
      currentMasterName = incomingName || currentMasterName || 'Master Data Gabungan';
    }
  }

  saveMasterData();

  res.json({
    success: true,
    totalPoles: polesDatabase.length,
    totalSpans: spansDatabase.length,
    masterName: currentMasterName,
    masterCleared: isMasterCleared,
    message: `Berhasil menyimpan ${poles.length} tiang ke master data tersimpan.`
  });
});

app.post('/api/poles/bulk-delete', (req, res) => {
  const { poleIds, spanIds, kmlSource } = req.body || {};
  const poleIdSet = new Set(
    (Array.isArray(poleIds) ? poleIds : []).map((id: unknown) => String(id || '').trim().toLowerCase()).filter(Boolean)
  );
  const spanIdSet = new Set(
    (Array.isArray(spanIds) ? spanIds : []).map((id: unknown) => String(id || '').trim().toLowerCase()).filter(Boolean)
  );
  const sourceKey = typeof kmlSource === 'string' ? kmlSource.trim().toLowerCase() : '';

  const removedPoleKeys = new Set<string>(poleIdSet);
  polesDatabase = polesDatabase.filter((p) => {
    const idLower = (p.id || '').trim().toLowerCase();
    const codeLower = (p.code || '').trim().toLowerCase();
    const pSource = (p.kmlSource || '').trim().toLowerCase();
    const matches =
      poleIdSet.has(idLower) ||
      poleIdSet.has(codeLower) ||
      (Boolean(sourceKey) && pSource === sourceKey);
    if (matches) {
      if (idLower) removedPoleKeys.add(idLower);
      if (codeLower) removedPoleKeys.add(codeLower);
      return false;
    }
    return true;
  });

  spansDatabase = spansDatabase.filter((s) => {
    const sId = (s.id || '').trim().toLowerCase();
    const sFrom = (s.fromPoleId || '').trim().toLowerCase();
    const sTo = (s.toPoleId || '').trim().toLowerCase();
    if (spanIdSet.has(sId)) return false;
    if (removedPoleKeys.has(sFrom) || removedPoleKeys.has(sTo)) return false;
    return true;
  });

  saveMasterData();
  res.json({
    success: true,
    totalPoles: polesDatabase.length,
    totalSpans: spansDatabase.length
  });
});

app.put('/api/poles/:id', (req, res) => {
  const { id } = req.params;
  const updatedData = req.body;

  const index = polesDatabase.findIndex(p => p.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Tiang tidak ditemukan' });
  }

  polesDatabase[index] = { ...polesDatabase[index], ...updatedData };
  saveMasterData();
  res.json({ success: true, pole: polesDatabase[index] });
});

app.delete('/api/poles/:id', (req, res) => {
  const { id } = req.params;
  const initialLength = polesDatabase.length;
  
  // Case-insensitive match or code match for exact target removal
  polesDatabase = polesDatabase.filter(p => p.id.toLowerCase() !== id.toLowerCase() && p.code.toLowerCase() !== id.toLowerCase());
  spansDatabase = spansDatabase.filter(s => s.fromPoleId.toLowerCase() !== id.toLowerCase() && s.toPoleId.toLowerCase() !== id.toLowerCase());

  if (polesDatabase.length === initialLength) {
    return res.status(404).json({ error: 'Tiang tidak ditemukan' });
  }

  saveMasterData();
  res.json({ success: true, message: `Tiang ${id} berhasil dihapus dari sistem GIS.` });
});

function resolveServerPoleAliases(idOrCode?: string): string[] {
  const key = (idOrCode || '').trim().toLowerCase();
  if (!key) return [];
  const matched = polesDatabase.find(
    (p) => (p.id && p.id.trim().toLowerCase() === key) || (p.code && p.code.trim().toLowerCase() === key)
  );
  return Array.from(
    new Set([key, matched?.id?.trim().toLowerCase(), matched?.code?.trim().toLowerCase()].filter(Boolean) as string[])
  );
}

function isServerSpanMatchingPair(s: CableSpan, fromAliases: string[], toAliases: string[]): boolean {
  if (fromAliases.length === 0 || toAliases.length === 0) return false;
  const sFrom = (s.fromPoleId || '').trim().toLowerCase();
  const sTo = (s.toPoleId || '').trim().toLowerCase();
  return (
    (fromAliases.includes(sFrom) && toAliases.includes(sTo)) ||
    (fromAliases.includes(sTo) && toAliases.includes(sFrom))
  );
}

// Cable Spans CRUD Routes
app.post('/api/spans', (req, res) => {
  const newSpan = req.body as CableSpan;
  if (!newSpan.fromPoleId || !newSpan.toPoleId) {
    return res.status(400).json({ error: 'fromPoleId dan toPoleId wajib diisi' });
  }

  if (!newSpan.id) {
    newSpan.id = `SPAN-USER-${Date.now()}`;
  }

  const targetId = newSpan.id.trim().toLowerCase();
  const fromAliases = resolveServerPoleAliases(newSpan.fromPoleId);
  const toAliases = resolveServerPoleAliases(newSpan.toPoleId);

  const hadExisting = spansDatabase.some(
    (s) => (s.id || '').trim().toLowerCase() === targetId || isServerSpanMatchingPair(s, fromAliases, toAliases)
  );

  spansDatabase = spansDatabase.filter(
    (s) => (s.id || '').trim().toLowerCase() !== targetId && !isServerSpanMatchingPair(s, fromAliases, toAliases)
  );

  spansDatabase.unshift(newSpan);
  saveMasterData();
  res.status(hadExisting ? 200 : 201).json({
    success: true,
    span: newSpan,
    updated: hadExisting,
    created: !hadExisting
  });
});

app.put('/api/spans/:id', (req, res) => {
  const decodedId = decodeURIComponent(req.params.id).trim().toLowerCase();
  const updatedData = req.body as Partial<CableSpan>;

  const index = spansDatabase.findIndex((s) => (s.id || '').trim().toLowerCase() === decodedId);
  if (index === -1) {
    const fromAliases = resolveServerPoleAliases(updatedData.fromPoleId);
    const toAliases = resolveServerPoleAliases(updatedData.toPoleId);
    const pairIndex = spansDatabase.findIndex((s) => isServerSpanMatchingPair(s, fromAliases, toAliases));
    if (pairIndex !== -1) {
      spansDatabase[pairIndex] = { ...spansDatabase[pairIndex], ...updatedData };
      saveMasterData();
      return res.json({ success: true, span: spansDatabase[pairIndex] });
    }
    if (updatedData.fromPoleId && updatedData.toPoleId) {
      const inserted = { ...updatedData, id: updatedData.id || req.params.id } as CableSpan;
      spansDatabase.unshift(inserted);
      saveMasterData();
      return res.json({ success: true, span: inserted });
    }
    return res.status(404).json({ error: 'Bentangan kabel tidak ditemukan' });
  }

  spansDatabase[index] = { ...spansDatabase[index], ...updatedData };
  saveMasterData();
  res.json({ success: true, span: spansDatabase[index] });
});

app.delete('/api/spans/:id', (req, res) => {
  const { id } = req.params;
  const decodedId = decodeURIComponent(id).trim().toLowerCase();
  const rawFrom = req.query.from ? decodeURIComponent(String(req.query.from)).trim() : undefined;
  const rawTo = req.query.to ? decodeURIComponent(String(req.query.to)).trim() : undefined;
  const fromAliases = resolveServerPoleAliases(rawFrom);
  const toAliases = resolveServerPoleAliases(rawTo);

  spansDatabase = spansDatabase.filter((s) => {
    const sId = (s.id || '').trim().toLowerCase();
    if (sId === decodedId) {
      return false;
    }
    if (isServerSpanMatchingPair(s, fromAliases, toAliases)) {
      return false;
    }
    return true;
  });

  saveMasterData();
  res.json({
    success: true,
    message: `Bentangan kabel ${id} berhasil dihapus dari sistem.`,
    remainingSpans: spansDatabase.length
  });
});

app.post('/api/spans/bulk-import', (req, res) => {
  const { spans: incomingSpans, replaceMatchedFeeders, affectedFeeders } = req.body || {};
  if (!Array.isArray(incomingSpans)) {
    return res.status(400).json({ error: 'Data spans harus berupa array' });
  }

  const normalizeFeeder = (f?: string) =>
    String(f || '')
      .toUpperCase()
      .replace(/\b(FEEDER|PENYULANG|JALUR)\b/g, ' ')
      .replace(/^P\.\s*/g, ' ')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();

  const poleFeederByAlias = new Map<string, string>();
  for (const p of polesDatabase) {
    const fk = normalizeFeeder(p.feeder);
    if (!fk) continue;
    if (p.id) poleFeederByAlias.set(p.id.trim().toLowerCase(), fk);
    if (p.code) poleFeederByAlias.set(p.code.trim().toLowerCase(), fk);
  }

  const affectedFeederSet = new Set(
    (Array.isArray(affectedFeeders) ? affectedFeeders : [])
      .map((f: unknown) => normalizeFeeder(String(f || '')))
      .filter(Boolean)
  );

  if (replaceMatchedFeeders && affectedFeederSet.size > 0) {
    spansDatabase = spansDatabase.filter((s) => {
      const spanFeederKey = normalizeFeeder(s.feeder);
      const fromFeederKey = poleFeederByAlias.get((s.fromPoleId || '').trim().toLowerCase()) || '';
      const toFeederKey = poleFeederByAlias.get((s.toPoleId || '').trim().toLowerCase()) || '';
      const matchesAffected =
        (spanFeederKey && affectedFeederSet.has(spanFeederKey)) ||
        (fromFeederKey && affectedFeederSet.has(fromFeederKey)) ||
        (toFeederKey && affectedFeederSet.has(toFeederKey));
      return !matchesAffected;
    });
  }

  for (const rawSpan of incomingSpans as CableSpan[]) {
    if (!rawSpan?.fromPoleId || !rawSpan?.toPoleId) continue;
    const spanObj: CableSpan = {
      ...rawSpan,
      id: rawSpan.id || `SPAN-KBL-${Date.now()}-${Math.floor(Math.random() * 1000)}`
    };
    const targetId = spanObj.id.trim().toLowerCase();
    const fromAliases = resolveServerPoleAliases(spanObj.fromPoleId);
    const toAliases = resolveServerPoleAliases(spanObj.toPoleId);

    spansDatabase = spansDatabase.filter(
      (s) => (s.id || '').trim().toLowerCase() !== targetId && !isServerSpanMatchingPair(s, fromAliases, toAliases)
    );
    spansDatabase.unshift(spanObj);
  }

  saveMasterData();
  res.json({
    success: true,
    importedSpans: incomingSpans.length,
    totalSpans: spansDatabase.length
  });
});

app.post('/api/spans/bulk-delete', (req, res) => {
  const { spanIds } = req.body || {};
  const idSet = new Set(
    (Array.isArray(spanIds) ? spanIds : [])
      .map((id: unknown) => String(id || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (idSet.size > 0) {
    spansDatabase = spansDatabase.filter((s) => !idSet.has((s.id || '').trim().toLowerCase()));
    saveMasterData();
  }
  res.json({
    success: true,
    totalSpans: spansDatabase.length
  });
});

app.post('/api/poles/:id/inspections', (req, res) => {
  const { id } = req.params;
  const inspection = req.body as InspectionRecord;

  const index = polesDatabase.findIndex(p => p.id === id);
  if (index === -1) {
    return res.status(404).json({ error: 'Tiang tidak ditemukan' });
  }

  const pole = polesDatabase[index];
  pole.lastInspectionDate = inspection.date || new Date().toISOString().split('T')[0];
  pole.physicalCondition = inspection.condition || pole.physicalCondition;
  pole.clearanceDistanceMeters = inspection.cableClearanceMeters ?? pole.clearanceDistanceMeters;
  pole.clearanceStatus = getClearanceStatus(pole.clearanceDistanceMeters, pole.type);
  pole.clearanceObject = inspection.clearanceObject || pole.clearanceObject;

  if (!pole.inspectionHistory) {
    pole.inspectionHistory = [];
  }
  pole.inspectionHistory.unshift(inspection);

  saveMasterData();
  res.json({ success: true, pole });
});

app.get('/api/spk', (req, res) => {
  res.json({ spks: spksDatabase });
});

// ROW Tree Inspections Routes (Form Peta Pohon)
app.get('/api/row-trees', (req, res) => {
  res.json({ trees: rowTreesDatabase });
});

app.post('/api/row-trees', (req, res) => {
  const tree = req.body as RowTreeInspection;
  if (!tree?.id) {
    return res.status(400).json({ error: 'ID pohon wajib diisi' });
  }
  rowTreesDatabase = [tree, ...rowTreesDatabase.filter((t) => t.id !== tree.id)];
  saveJsonArrayFile(ROW_TREES_DATA_PATH, rowTreesDatabase);
  res.json({ success: true, tree });
});

app.post('/api/row-trees/bulk-import', (req, res) => {
  const { trees } = req.body || {};
  if (!Array.isArray(trees)) {
    return res.status(400).json({ error: 'Data trees harus berupa array' });
  }
  const incomingIds = new Set(trees.map((t: RowTreeInspection) => t?.id).filter(Boolean));
  rowTreesDatabase = [
    ...trees.filter((t: RowTreeInspection) => Boolean(t?.id)),
    ...rowTreesDatabase.filter((t) => !incomingIds.has(t.id))
  ];
  saveJsonArrayFile(ROW_TREES_DATA_PATH, rowTreesDatabase);
  res.json({ success: true, totalTrees: rowTreesDatabase.length });
});

app.delete('/api/row-trees/:id', (req, res) => {
  const decodedId = decodeURIComponent(req.params.id).trim();
  rowTreesDatabase = rowTreesDatabase.filter((t) => t.id !== decodedId);
  saveJsonArrayFile(ROW_TREES_DATA_PATH, rowTreesDatabase);
  res.json({ success: true, deletedId: decodedId, totalTrees: rowTreesDatabase.length });
});

app.post('/api/row-trees/bulk-delete', (req, res) => {
  const { treeIds } = req.body || {};
  const idSet = new Set(
    (Array.isArray(treeIds) ? treeIds : []).map((id: unknown) => String(id || '').trim()).filter(Boolean)
  );
  rowTreesDatabase = rowTreesDatabase.filter((t) => !idSet.has(t.id));
  saveJsonArrayFile(ROW_TREES_DATA_PATH, rowTreesDatabase);
  res.json({ success: true, totalTrees: rowTreesDatabase.length });
});

// KMZ Upload History Routes
app.get('/api/kmz-history', (req, res) => {
  res.json({ history: kmzHistoryDatabase });
});

app.post('/api/kmz-history', (req, res) => {
  const record = req.body as KmzUploadHistoryRecord;
  if (!record?.id) {
    return res.status(400).json({ error: 'ID riwayat wajib diisi' });
  }
  kmzHistoryDatabase = [record, ...kmzHistoryDatabase.filter((r) => r.id !== record.id)];
  saveJsonArrayFile(KMZ_HISTORY_DATA_PATH, kmzHistoryDatabase);
  res.json({ success: true, record });
});

app.delete('/api/kmz-history/:id', (req, res) => {
  const decodedId = decodeURIComponent(req.params.id).trim();
  kmzHistoryDatabase = kmzHistoryDatabase.filter((r) => r.id !== decodedId);
  saveJsonArrayFile(KMZ_HISTORY_DATA_PATH, kmzHistoryDatabase);
  res.json({ success: true, deletedId: decodedId });
});

app.post('/api/spk', (req, res) => {
  const newSpk = req.body as MaintenanceWorkOrder;
  if (!newSpk.spkNumber) {
    newSpk.spkNumber = `SPK/ULP-BGL/2026/${String(spksDatabase.length + 101).padStart(3, '0')}`;
  }
  if (!newSpk.id) {
    newSpk.id = `SPK-${Date.now()}`;
  }
  if (!newSpk.createdAt) {
    newSpk.createdAt = new Date().toISOString().split('T')[0];
  }
  spksDatabase.unshift(newSpk);

  // Update target pole spkStatus
  if (newSpk.poleId) {
    const poleIndex = polesDatabase.findIndex(p => p.id === newSpk.poleId);
    if (poleIndex !== -1) {
      polesDatabase[poleIndex].spkStatus = 'SPK Diterbitkan';
    }
  }

  res.status(201).json({ success: true, spk: newSpk });
});

app.delete('/api/spk/:id', (req, res) => {
  const spkId = decodeURIComponent(req.params.id);
  const index = spksDatabase.findIndex(s => s.id === spkId);
  if (index === -1) {
    return res.status(404).json({ error: 'SPK tidak ditemukan' });
  }
  const [removedSpk] = spksDatabase.splice(index, 1);

  if (removedSpk?.poleId) {
    const hasOtherSpk = spksDatabase.some(s => s.poleId === removedSpk.poleId);
    if (!hasOtherSpk) {
      const poleIndex = polesDatabase.findIndex(p => p.id === removedSpk.poleId);
      if (poleIndex !== -1 && polesDatabase[poleIndex].spkStatus === 'SPK Diterbitkan') {
        polesDatabase[poleIndex].spkStatus = 'Belum SPK';
        saveMasterData();
      }
    }
  }

  res.json({ success: true, deletedId: spkId });
});

// Authentication Endpoint
app.post('/api/auth/login', (req, res) => {
  const { userId, username, email, password } = req.body;
  const targetId = (userId || username || email || '').trim().toUpperCase();
  const inputPassword = (password || '').trim();

  if (!targetId || !inputPassword) {
    return res.status(400).json({ error: 'User ID dan Password wajib diisi' });
  }

  const user = usersDatabase.find(u => 
    u.userId.trim().toUpperCase() === targetId || 
    (u.email && u.email.trim().toLowerCase() === targetId.toLowerCase())
  );

  if (!user) {
    return res.status(401).json({ error: 'User ID atau Email tidak terdaftar dalam sistem GROW' });
  }

  if (user.status === 'Nonaktif') {
    return res.status(403).json({ error: 'Akun ini sedang dinonaktifkan oleh Administrator. Hubungi ULP Baguala.' });
  }

  if (user.password !== inputPassword) {
    return res.status(401).json({ error: 'Password yang Anda masukkan salah. Silakan coba lagi.' });
  }

  // Update last login
  user.lastLogin = new Date().toISOString().split('T')[0];
  saveUsersData();

  const { password: _, ...safeUser } = user;
  res.json({ success: true, user: safeUser, message: 'Login berhasil. Selamat datang di Dashboard GROW.' });
});

// Users Management CRUD
app.get('/api/users', (req, res) => {
  res.json({ users: usersDatabase });
});

app.post('/api/users', (req, res) => {
  const { userId, name, role, password, unit, email, status } = req.body;
  if (!userId || !name || !password) {
    return res.status(400).json({ error: 'User ID, Nama Lengkap, dan Password wajib diisi' });
  }

  const cleanUserId = userId.trim();
  const exists = usersDatabase.some(u => u.userId.toUpperCase() === cleanUserId.toUpperCase());
  if (exists) {
    return res.status(400).json({ error: `User ID "${cleanUserId}" sudah terdaftar dalam sistem.` });
  }

  const newUser: UserAccount = {
    id: `USR-${cleanUserId}-${Date.now()}`,
    userId: cleanUserId,
    name: name.trim(),
    role: role || 'Petugas Yantek',
    password: password.trim(),
    unit: unit || 'ULP Baguala',
    email: email ? email.trim() : undefined,
    status: status || 'Aktif',
    createdAt: new Date().toISOString().split('T')[0]
  };

  usersDatabase.unshift(newUser);
  saveUsersData();

  res.status(201).json({ success: true, user: newUser, message: 'User baru berhasil ditambahkan.' });
});

app.put('/api/users/:id', (req, res) => {
  const { id } = req.params;
  const index = usersDatabase.findIndex(u => u.id === id || u.userId.toUpperCase() === id.toUpperCase());
  if (index === -1) {
    return res.status(404).json({ error: 'User tidak ditemukan' });
  }

  const updated = req.body;
  // If target is primary admin 9925045ZY, prevent deactivation
  if (usersDatabase[index].userId === '9925045ZY' && updated.status === 'Nonaktif') {
    return res.status(400).json({ error: 'User Administrator utama tidak dapat dinonaktifkan.' });
  }

  usersDatabase[index] = {
    ...usersDatabase[index],
    ...updated,
    id: usersDatabase[index].id,
    userId: updated.userId ? updated.userId.trim() : usersDatabase[index].userId
  };

  saveUsersData();
  res.json({ success: true, user: usersDatabase[index], message: 'Data user berhasil diperbarui.' });
});

app.delete('/api/users/:id', (req, res) => {
  const { id } = req.params;
  const target = usersDatabase.find(u => u.id === id || u.userId.toUpperCase() === id.toUpperCase());
  if (!target) {
    return res.status(404).json({ error: 'User tidak ditemukan' });
  }

  if (target.userId === '9925045ZY') {
    return res.status(400).json({ error: 'User Administrator utama (9925045ZY) tidak dapat dihapus demi keamanan sistem.' });
  }

  usersDatabase = usersDatabase.filter(u => u.id !== target.id);
  saveUsersData();
  res.json({ success: true, message: `User ${target.userId} (${target.name}) berhasil dihapus.` });
});

// AI Gemini Endpoints
app.post('/api/ai/analyze', async (req, res) => {
  try {
    const targetPoles =
      Array.isArray(req.body?.poles) && req.body.poles.length > 0
        ? (req.body.poles as PoleData[])
        : polesDatabase;
    const targetSpans =
      Array.isArray(req.body?.spans)
        ? (req.body.spans as CableSpan[])
        : spansDatabase;
    const result = await analyzePoleDataWithGemini(targetPoles, targetSpans);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menjalankan analisis AI' });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  const { question } = req.body;
  if (!question) {
    return res.status(400).json({ error: 'Pertanyaan wajib diisi' });
  }

  try {
    const answer = await askGeminiAiAssistant(question, polesDatabase);
    res.json({ answer });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal memproses pertanyaan AI' });
  }
});

// Vite Middleware Setup
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      const url = req.originalUrl;
      try {
        let template = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        // Guarantee WebSocket shim runs before @vite/client
        const wsShim = `<script>
(function() {
  var origConsoleError = console.error;
  console.error = function() {
    var s = Array.prototype.slice.call(arguments).map(function(a){ return String((a && a.message) || a); }).join(' ');
    if (s.indexOf('WebSocket') !== -1 || (s.indexOf('[vite]') !== -1 && s.indexOf('closed') !== -1)) return;
    return origConsoleError.apply(console, arguments);
  };
  if (window.WebSocket) {
    var RealWS = window.WebSocket;
    window.WebSocket = function(url, protocols) {
      var isVite = protocols === 'vite-hmr' || 
        (Array.isArray(protocols) && protocols.indexOf('vite-hmr') !== -1) ||
        (typeof url === 'string' && (url.indexOf('/@vite') !== -1 || url.indexOf('ais-dev') !== -1));
      if (isVite) {
        var listeners = {};
        var fake = {
          readyState: 1, protocol: 'vite-hmr', url: url, bufferedAmount: 0, extensions: '', binaryType: 'blob',
          send: function() {},
          close: function() { fake.readyState = 3; },
          addEventListener: function(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
          removeEventListener: function(t, fn) { if (listeners[t]) listeners[t] = listeners[t].filter(function(f){ return f !== fn; }); },
          dispatchEvent: function(e) { (listeners[e.type] || []).forEach(function(f){ try { f.call(fake, e); } catch(x){} }); return true; },
          onopen: null, onclose: null, onerror: null, onmessage: null
        };
        setTimeout(function() {
          fake.readyState = 1;
          var ev = new Event('open');
          if (typeof fake.onopen === 'function') fake.onopen(ev);
          fake.dispatchEvent(ev);
        }, 0);
        return fake;
      }
      return new RealWS(url, protocols);
    };
    window.WebSocket.prototype = RealWS.prototype;
    window.WebSocket.CONNECTING = 0; window.WebSocket.OPEN = 1; window.WebSocket.CLOSING = 2; window.WebSocket.CLOSED = 3;
  }
})();
</script>`;
        template = template.replace('<head>', '<head>' + wsShim);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    app.use(express.static('dist'));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`⚡ PLN ULP Baguala GIS Server running at http://localhost:${PORT}`);
  });
}

startServer();
