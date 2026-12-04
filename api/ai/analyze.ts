import { GoogleGenAI, Type } from '@google/genai';
import { calculatePlnEnsAnalysis } from '../../src/utils/ensCalculator.js';
import { calculateNetworkHealthMetrics, isPoleCritical, isPoleRowViolation } from '../../src/utils/networkHealth.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const poles = Array.isArray(req.body?.poles) ? req.body.poles : [];
  const spans = Array.isArray(req.body?.spans) ? req.body.spans : [];
  const ensCalculation = calculatePlnEnsAnalysis(poles);
  const healthMetrics = calculateNetworkHealthMetrics(poles, spans);

  const apiKey = process.env.GEMINI_API_KEY;

  if (apiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build'
          }
        }
      });

      const priorityPoles = poles
        .filter((p: any) => isPoleRowViolation(p) || p.physicalCondition !== 'Baik')
        .slice(0, 40)
        .map((p: any) => ({
          id: p.id,
          code: p.code,
          feeder: p.feeder,
          type: p.type,
          location: p.locationName,
          condition: p.physicalCondition,
          clearanceMeters: p.clearanceDistanceMeters,
          clearanceStatus: p.clearanceStatus,
          clearanceObject: p.clearanceObject
        }));

      const prompt = `Anda adalah Sistem Analis AI Pemeliharaan Jaringan Distribusi Listrik untuk PLN ULP Baguala Ambon.
Batas ROW Permen ESDM: JTR minimal 1.0m, JTM 20kV minimal 3.0m, SUTT minimal 5.0m.
Statistik Jaringan Aktual: Total ${poles.length} tiang (${healthMetrics.safePolesCount} aman, ${healthMetrics.rowViolationsPolesCount} pelanggaran ROW, ${healthMetrics.criticalPolesCount} kritis) dan ${spans.length} segmen kabel (${healthMetrics.safeSpansCount} aman, ${healthMetrics.rowViolationsSpansCount} pelanggaran ROW, ${healthMetrics.criticalSpansCount} kritis). Indeks Kesehatan Jaringan: ${healthMetrics.gridHealthScore}%.
Standar ENS: SPLN No. 68-1B : 1986. Potensi ENS: ${ensCalculation.totalPotentialEnsKwh} kWh, Estimasi Kerugian: Rp ${ensCalculation.totalPotentialLossRp}.
Sampel tiang prioritas: ${JSON.stringify(priorityPoles, null, 2)}
Berikan analisis JSON dengan properti: gridHealthScore (gunakan ${healthMetrics.gridHealthScore}), summary, criticalPolesCount, rowViolationsCount, riskAssessment, preventiveActionPlan, generatedSpkDrafts.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              gridHealthScore: { type: Type.INTEGER },
              summary: { type: Type.STRING },
              criticalPolesCount: { type: Type.INTEGER },
              rowViolationsCount: { type: Type.INTEGER },
              riskAssessment: {
                type: Type.OBJECT,
                properties: {
                  highRiskPoles: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        poleId: { type: Type.STRING },
                        location: { type: Type.STRING },
                        reason: { type: Type.STRING },
                        riskLevel: { type: Type.STRING }
                      },
                      required: ['poleId', 'location', 'reason', 'riskLevel']
                    }
                  },
                  vegetationThreats: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        poleId: { type: Type.STRING },
                        distance: { type: Type.NUMBER },
                        object: { type: Type.STRING },
                        action: { type: Type.STRING }
                      },
                      required: ['poleId', 'distance', 'object', 'action']
                    }
                  }
                },
                required: ['highRiskPoles', 'vegetationThreats']
              },
              preventiveActionPlan: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    step: { type: Type.INTEGER },
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    assignedUnit: { type: Type.STRING },
                    targetDays: { type: Type.INTEGER }
                  },
                  required: ['step', 'title', 'description', 'assignedUnit', 'targetDays']
                }
              },
              generatedSpkDrafts: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    poleId: { type: Type.STRING },
                    locationName: { type: Type.STRING },
                    issueType: { type: Type.STRING },
                    priority: { type: Type.STRING },
                    assignedTeam: { type: Type.STRING },
                    aiRecommendation: { type: Type.STRING }
                  },
                  required: ['poleId', 'locationName', 'issueType', 'priority', 'assignedTeam', 'aiRecommendation']
                }
              }
            },
            required: ['gridHealthScore', 'summary', 'criticalPolesCount', 'rowViolationsCount', 'riskAssessment', 'preventiveActionPlan', 'generatedSpkDrafts']
          }
        }
      });

      if (response.text) {
        const parsed = JSON.parse(response.text);
        parsed.gridHealthScore = healthMetrics.gridHealthScore;
        parsed.networkHealth = healthMetrics;
        parsed.criticalPolesCount = healthMetrics.criticalPolesCount;
        parsed.rowViolationsCount = healthMetrics.rowViolationsPolesCount;
        parsed.ensAnalysis = ensCalculation;
        return res.status(200).json(parsed);
      }
    } catch (e) {
      console.error('Vercel Gemini analyze error, falling back to local calculation:', e);
    }
  }

  // Deterministic fallback based on proportional ROW & physical condition across poles and spans
  const atRiskPoles = poles
    .filter((p: any) => isPoleRowViolation(p) || p.physicalCondition !== 'Baik')
    .sort((a: any, b: any) => (a.clearanceDistanceMeters ?? 99) - (b.clearanceDistanceMeters ?? 99));
  const rowViolatingPoles = poles
    .filter((p: any) => isPoleRowViolation(p))
    .sort((a: any, b: any) => (a.clearanceDistanceMeters ?? 99) - (b.clearanceDistanceMeters ?? 99));

  const spanSummaryText =
    healthMetrics.totalSpansCount > 0
      ? ` dan ${healthMetrics.totalSpansCount.toLocaleString('id-ID')} segmen kabel (${healthMetrics.rowViolationsSpansCount} segmen melanggar ROW / kritis)`
      : '';

  return res.status(200).json({
    gridHealthScore: healthMetrics.gridHealthScore,
    networkHealth: healthMetrics,
    summary: `Analisis sistematis jaringan PLN ULP Baguala berbasis ${poles.length.toLocaleString('id-ID')} titik tiang${spanSummaryText}. Ditemukan ${healthMetrics.rowViolationsPolesCount} tiang melanggar jarak aman (ROW) dan ${healthMetrics.criticalPolesCount} tiang berkondisi kritis/miring (skor kesehatan tiang ${healthMetrics.poleHealthScore}% & kabel ${healthMetrics.spanHealthScore}%). Estimasi potensi ENS akibat gangguan vegetasi mencapai ${ensCalculation.totalPotentialEnsKwh.toLocaleString('id-ID')} kWh (${ensCalculation.totalPotentialEnsMwh} MWh) dengan potensi kerugian penjualan Rp ${ensCalculation.totalPotentialLossRp.toLocaleString('id-ID')}.`,
    criticalPolesCount: healthMetrics.criticalPolesCount,
    rowViolationsCount: healthMetrics.rowViolationsPolesCount,
    ensAnalysis: ensCalculation,
    riskAssessment: {
      highRiskPoles: atRiskPoles.slice(0, 30).map((p: any) => ({
        poleId: p.id,
        location: p.locationName || 'Wilayah ULP Baguala',
        reason: `Jarak kabel ${p.clearanceDistanceMeters}m (${p.clearanceStatus}) & kondisi tiang ${p.physicalCondition}`,
        riskLevel: isPoleCritical(p) ? 'Kritis' : 'Tinggi'
      })),
      vegetationThreats: rowViolatingPoles.slice(0, 30).map((p: any) => ({
        poleId: p.id,
        distance: p.clearanceDistanceMeters,
        object: p.clearanceObject || 'Pohon Kelapa / Bangunan',
        action: `Pangkas dahan/pohon radius 3.5m dari kawat konduktor ${p.type}`
      }))
    },
    preventiveActionPlan: [
      {
        step: 1,
        title: 'Pemberitahuan & Rabas Pohon Darurat (ROW)',
        description: `Regu Yantek Passo & Baguala melakukan pemangkasan darurat pada ${healthMetrics.rowViolationsPolesCount} titik tiang dan ${healthMetrics.rowViolationsSpansCount} segmen kabel yang melanggar jarak aman ROW.`,
        assignedUnit: 'Regu Rabas ULP Baguala',
        targetDays: 2
      },
      {
        step: 2,
        title: 'Peninggian Travers & Penggantian Tiang Miring',
        description: `Penguatan pondasi pada ${healthMetrics.criticalPolesCount} tiang kritis serta perbaikan ${healthMetrics.criticalSpansCount} bentangan kabel kritis di jalur utama Lateri & Passo.`,
        assignedUnit: 'Tim Pemeliharaan Konstruksi',
        targetDays: 5
      },
      {
        step: 3,
        title: 'Inspeksi Ulang Thermovision Trafo & Arrester',
        description: 'Pengukuran beban puncak dan pemeriksaan ketahanan isolasi pada seluruh Gardu Trafo Tiang ULP Baguala.',
        assignedUnit: 'Inspektor Harkat Baguala',
        targetDays: 7
      }
    ],
    generatedSpkDrafts: rowViolatingPoles.slice(0, 20).map((p: any, idx: number) => ({
      poleId: p.id,
      locationName: p.locationName || 'ULP Baguala',
      issueType: `Rabas Pohon & Penataan Kabel (${p.clearanceStatus})`,
      priority: isPoleCritical(p) ? 'Kritis' : 'Tinggi',
      assignedTeam: `Tim Yantek Regu ${idx % 2 === 0 ? 'A Passo' : 'B Waiheru'}`,
      aiRecommendation: `Prioritas pemangkasan vegetasi pada ${p.locationName || 'lokasi tiang'}. Pertahankan jarak bebas aman minimal 3.0 Meter sesuai Permen ESDM / SPLN.`
    }))
  });
}
