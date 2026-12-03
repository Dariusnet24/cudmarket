import { z } from 'zod';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';

const aiIntentSchema = z.object({
  normalizedQuery: z.string().max(300).default(''),
  keywords: z.array(z.string().max(60)).max(12).default([]),
  category: z.string().max(80).nullable().optional(),
  condition: z.enum(['NEW', 'USED']).nullable().optional(),
  minPrice: z.number().nonnegative().nullable().optional(),
  maxPrice: z.number().nonnegative().nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  brand: z.string().max(100).nullable().optional(),
  explanation: z.string().max(300).default(''),
});

export type AiSearchIntent = z.infer<typeof aiIntentSchema>;

const SYNONYMS: Record<string, string> = {
  celular: 'telefono smartphone',
  movil: 'telefono smartphone',
  telefono: 'smartphone',
  compu: 'computadora laptop',
  computadora: 'laptop',
  laptop: 'computadora',
  refri: 'refrigerador nevera',
  refrigerador: 'nevera',
  moto: 'motocicleta',
  carro: 'automovil vehiculo',
  bici: 'bicicleta',
  audifonos: 'auriculares',
  auriculares: 'audifonos',
  tv: 'televisor television',
  consola: 'playstation xbox nintendo',
  play: 'playstation',
  zapatos: 'calzado',
  ropa: 'vestimenta',
};

const STOPWORDS = new Set([
  'de', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'para', 'por', 'con', 'sin',
  'en', 'y', 'o', 'que', 'del', 'al', 'mi', 'me', 'busco', 'quiero', 'necesito', 'vendo',
  'comprar', 'nuevo', 'usado', 'hasta', 'desde', 'menos', 'mas', 'más', 'precio', 'barato',
]);

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s$.,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function localSearchIntent(query: string): AiSearchIntent {
  const normalized = normalize(query);
  const tokens = normalized.split(' ').filter((t) => t.length > 2 && !STOPWORDS.has(t));
  const keywords = new Set<string>();
  for (const token of tokens) {
    keywords.add(token);
    const syn = SYNONYMS[token];
    if (syn) syn.split(' ').forEach((s) => keywords.add(s));
  }
  let minPrice: number | null = null;
  let maxPrice: number | null = null;
  const range = normalized.match(/(\d+(?:[.,]\d+)?)\s*(?:-|a|hasta)\s*(\d+(?:[.,]\d+)?)/);
  if (range) {
    minPrice = Number(range[1].replace(',', '.'));
    maxPrice = Number(range[2].replace(',', '.'));
  } else if (/(menos de|hasta|maximo|máximo|debajo de)/.test(normalized)) {
    const m = normalized.match(/(\d+(?:[.,]\d+)?)/);
    if (m) maxPrice = Number(m[1].replace(',', '.'));
  } else {
    const m = normalized.match(/(?:desde|mas de|más de|minimo|mínimo)\s*\$?\s*(\d+(?:[.,]\d+)?)/);
    if (m) minPrice = Number(m[1].replace(',', '.'));
  }
  const condition = /\b(usado|usada|segunda mano|seminuevo)\b/.test(normalized)
    ? 'USED'
    : /\b(nuevo|nueva|sellado)\b/.test(normalized)
      ? 'NEW'
      : null;
  return {
    normalizedQuery: normalized,
    keywords: [...keywords].slice(0, 12),
    category: null,
    condition,
    minPrice,
    maxPrice,
    city: null,
    brand: null,
    explanation: 'Búsqueda local con normalización de texto y sinónimos.',
  };
}

async function callDeepSeek(system: string, user: string, maxTokens = 700): Promise<string> {
  if (!env.DEEPSEEK_API_KEY) throw new AppError('IA no configurada', 503, 'AI_NOT_CONFIGURED');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${env.DEEPSEEK_BASE_URL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.DEEPSEEK_MODEL,
        temperature: 0.1,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      logger.warn({ status: response.status, body: body.slice(0, 300) }, 'DeepSeek error');
      throw new AppError('El servicio de IA no está disponible', 502, 'AI_UPSTREAM_ERROR');
    }
    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new AppError('Respuesta de IA vacía', 502, 'AI_EMPTY');
    return content;
  } finally {
    clearTimeout(timeout);
  }
}

function parseJson<T>(content: string, schema: z.ZodSchema<T>): T {
  const cleaned = content.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  return schema.parse(parsed);
}

export async function interpretSearch(query: string, categories: string[]): Promise<AiSearchIntent> {
  const trimmed = query.trim().slice(0, 300);
  if (!trimmed) return localSearchIntent('');
  if (!env.DEEPSEEK_API_KEY) return localSearchIntent(trimmed);

  const system = `Eres el motor de búsqueda de CUDMarket, un marketplace de artículos nuevos y usados en Venezuela.
Devuelve SOLO JSON válido con esta forma:
{"normalizedQuery":"","keywords":[""],"category":null,"condition":null,"minPrice":null,"maxPrice":null,"city":null,"brand":null,"explanation":""}
Reglas: interpreta errores de escritura, sinónimos y lenguaje natural. condition solo "NEW" o "USED".
Los precios están en USD, sin símbolos. category debe ser una de: ${categories.join(', ') || 'ninguna'}.
No inventes ciudades ni marcas. Usa null cuando no se deduzca. keywords: 1-8 términos útiles para buscar en título/descripción.`;
  try {
    const content = await callDeepSeek(system, `Búsqueda del usuario: "${trimmed}"`, 500);
    const parsed = parseJson(content, aiIntentSchema);
    return {
      normalizedQuery: parsed.normalizedQuery ?? trimmed,
      keywords: (parsed.keywords ?? []).map((k) => k.toLowerCase().trim()).filter(Boolean).slice(0, 10),
      explanation: parsed.explanation || 'Interpretación semántica de la búsqueda.',
    };
  } catch (error) {
    logger.warn({ err: error }, 'IA de búsqueda falló; usando fallback local');
    return localSearchIntent(trimmed);
  }
}

const forumAnalysisSchema = z.object({
  summary: z.string().max(800),
  clusters: z
    .array(
      z.object({
        theme: z.string().max(100),
        count: z.number().int().nonnegative(),
        priority: z.number().int().min(1).max(5),
        suggestionIds: z.array(z.string()).max(50),
        recommendation: z.string().max(500),
      }),
    )
    .max(20),
});

export async function analyzeForum() {
  const suggestions = await prisma.forumSuggestion.findMany({
    where: { status: { in: ['OPEN', 'PLANNED', 'IN_PROGRESS'] } },
    orderBy: [{ upvotes: 'desc' }, { createdAt: 'desc' }],
    take: 120,
    select: { id: true, title: true, body: true, category: true, upvotes: true, status: true },
  });
  if (suggestions.length === 0) {
    return { summary: 'No hay sugerencias para analizar.', clusters: [], generatedBy: 'local' as const, insightId: null };
  }

  let analysis: z.infer<typeof forumAnalysisSchema>;
  let generatedBy: 'deepseek' | 'local' = 'deepseek';
  if (env.DEEPSEEK_API_KEY) {
    const system = `Eres analista de producto de CUDMarket. Agrupa sugerencias de usuarios por tema, detecta las más repetidas y prioriza (1=urgente, 5=baja).
Devuelve SOLO JSON:
{"summary":"","clusters":[{"theme":"","count":0,"priority":1,"suggestionIds":["uuid"],"recommendation":""}]}
Usa únicamente IDs reales del listado. Máximo 10 clusters. No incluyas datos personales.`;
    const data = suggestions
      .map((s) => `ID=${s.id} | votos=${s.upvotes} | cat=${s.category} | ${s.title}: ${s.body.slice(0, 400)}`)
      .join('\n');
    try {
      const content = await callDeepSeek(system, `Sugerencias:\n${data}`, 1800);
      analysis = parseJson(content, forumAnalysisSchema);
    } catch (error) {
      logger.warn({ err: error }, 'Análisis IA del foro falló; usando agrupación local');
      analysis = localForumAnalysis(suggestions);
      generatedBy = 'local';
    }
  } else {
    analysis = localForumAnalysis(suggestions);
    generatedBy = 'local';
  }

  const validIds = new Set(suggestions.map((s) => s.id));
  for (const cluster of analysis.clusters) {
    const ids = cluster.suggestionIds.filter((id) => validIds.has(id));
    if (ids.length === 0) continue;
    await prisma.forumSuggestion.updateMany({
      where: { id: { in: ids } },
      data: {
        aiCluster: cluster.theme.slice(0, 100),
        aiPriority: Math.min(5, Math.max(1, cluster.priority)),
        aiSummary: cluster.recommendation.slice(0, 1000),
      },
    });
  }

  const insight = await prisma.aiInsight.create({
    data: {
      scope: 'FORUM',
      result: JSON.parse(JSON.stringify(analysis)) as object,
      model: generatedBy === 'deepseek' ? env.DEEPSEEK_MODEL : 'local-clustering',
    },
  });
  return { ...analysis, generatedBy, insightId: insight.id };
}

function localForumAnalysis(
  suggestions: Array<{
    id: string;
    title: string;
    body: string;
    category: string;
    upvotes: number;
    status: string;
  }>,
): z.infer<typeof forumAnalysisSchema> {
  const themes: Array<{ theme: string; re: RegExp }> = [
    { theme: 'Pagos y retiros', re: /pago|retiro|deposito|depósito|banco|comision|comisión|fee|saldo/i },
    { theme: 'Envíos y logística', re: /envio|envío|entrega|sucursal|agencia|transport|tracking|paquete/i },
    { theme: 'Búsqueda y catálogo', re: /buscar|búsqueda|filtro|categoria|categoría|producto|anuncio/i },
    { theme: 'Experiencia y usabilidad', re: /interfaz|app|diseño|usabilidad|rapido|rápido|lento|notificaci/i },
    { theme: 'Confianza y seguridad', re: /estafa|seguridad|verificaci|kyc|qr|fraude|reputaci/i },
    { theme: 'Soporte y apelaciones', re: /soporte|ayuda|apelaci|reclamo|problema|respuesta/i },
  ];
  const grouped = new Map<string, typeof suggestions>();
  for (const s of suggestions) {
    const text = `${s.title} ${s.body} ${s.category}`;
    const theme = themes.find((t) => t.re.test(text))?.theme ?? 'Otros';
    grouped.set(theme, [...(grouped.get(theme) ?? []), s]);
  }
  const clusters = [...grouped.entries()]
    .map(([theme, items]) => ({
      theme,
      count: items.length,
      priority: Math.max(1, Math.min(5, 5 - Math.floor(items.length / 3))),
      suggestionIds: items.slice(0, 50).map((i) => i.id),
      recommendation:
        items.length >= 5
          ? `Tema recurrente (${items.length} sugerencias). Priorizar en el próximo ciclo.`
          : `Tema con ${items.length} sugerencia(s). Monitorear.`,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  return {
    summary: `Se agruparon ${suggestions.length} sugerencias en ${clusters.length} temas. El más recurrente es "${clusters[0]?.theme ?? 'ninguno'}".`,
    clusters,
  };
}
