
import { ColumnDef, Mapping, MappingAlgorithm, Transformation, TableDef } from '../types';
import { generateGeminiMappingsEnhanced, getColumnEmbeddings } from './geminiService';
import { 
  enterpriseMapper, 
  EnterpriseMatchResult,
  analyzeColumnMapping 
} from './enterpriseMapper';
import { 
  EnhancedKnowledgeGraph, 
  EnhancedGraphNode,
  AssetType,
  detectAssetType 
} from './enterpriseKnowledgeGraph';

// ============================================================================
// METADATA CONTEXT TYPE - Passed to all enhanced matchers
// ============================================================================

export interface ColumnMetadataContext {
  semanticType?: string;       // 'identifier', 'measurement', 'date', 'categorical'
  assetType?: AssetType;       // 'well', 'zone', 'sensor', etc.
  statistics?: {
    min?: number;
    max?: number;
    mean?: number;
    std?: number;
    distinctCount?: number;
    nullPercentage?: number;
  };
  patterns?: string[];         // Detected patterns like 'WELL-###'
  correlatedWith?: string[];   // Other columns this correlates with
  qualityScore?: number;       // 0-1
}

export type MetadataMap = Map<string, ColumnMetadataContext>;

/**
 * Build metadata context from Knowledge Graph nodes
 * Keys by both column ID and column name for flexible lookup
 */
const buildMetadataMap = (kg?: EnhancedKnowledgeGraph): MetadataMap => {
  const map = new Map<string, ColumnMetadataContext>();
  if (!kg) return map;
  
  for (const node of kg.nodes) {
    if (node.type !== 'column') continue;
    
    // Find correlated columns from edges
    const correlatedWith = kg.edges
      .filter(e => e.source === node.id && e.relationshipType === 'CORRELATES')
      .map(e => e.target);
    
    const context: ColumnMetadataContext = {
      semanticType: node.semanticType,
      assetType: node.assetType,
      statistics: node.statistics,
      correlatedWith,
      qualityScore: node.qualityScore,
    };
    
    // Key by both ID and name for flexible lookup
    map.set(node.id, context);
    map.set(node.name.toLowerCase(), context);
  }
  
  return map;
};

// --- UTILS ---

const normalize = (str: string) => {
    return str
        .replace(/([a-z])([A-Z])/g, '$1 $2') // split camelCase
        .replace(/[_\-\.]/g, ' ')             // split snake_case
        .toLowerCase()
        .trim();
};

const tokenize = (str: string) => normalize(str).split(/\s+/).filter(Boolean);

/**
 * Cosine Similarity for Vector Comparison
 */
const cosineSimilarity = (vecA: number[], vecB: number[]): number => {
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
};

/**
 * Trigram Similarity (used in COMA)
 * "pressure" -> ["pre", "res", "ess", "ssu", "sur", "ure"]
 */
const getTrigrams = (str: string): Set<string> => {
    const s = normalize(str);
    const trigrams = new Set<string>();
    for (let i = 0; i < s.length - 2; i++) {
        trigrams.add(s.substring(i, i + 3));
    }
    return trigrams;
};

// --- 1. VALENTINA (Jaccard + Levenshtein) ---

const calculateJaccardSimilarity = (s1: string, s2: string): number => {
    const t1 = new Set(tokenize(s1));
    const t2 = new Set(tokenize(s2));
    if (t1.size === 0 || t2.size === 0) return 0;
    const intersection = new Set([...t1].filter(x => t2.has(x)));
    const union = new Set([...t1, ...t2]);
    return intersection.size / union.size;
};

const calculateLevenshteinSimilarity = (s1: string, s2: string): number => {
    const a = normalize(s1);
    const b = normalize(s2);
    if (a.length === 0) return b.length === 0 ? 1.0 : 0.0;
    if (b.length === 0) return 0.0;

    const matrix = Array(b.length + 1).fill(null).map(() => Array(a.length + 1).fill(null));
    for (let i = 0; i <= b.length; i++) matrix[i][0] = i;
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            const indicator = b[i - 1] === a[j - 1] ? 0 : 1;
            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + indicator
            );
        }
    }
    return 1.0 - (matrix[b.length][a.length] / Math.max(a.length, b.length));
};

/**
 * VALENTINA ENHANCED - String similarity + Metadata Hints
 * 
 * Enhancements from research:
 * - Asset type matching boost (well→well, zone→zone)
 * - Semantic type alignment bonus
 * - Data type compatibility check
 */
export const runValentinaHeuristic = (
    sourceCols: ColumnDef[], 
    targetCols: ColumnDef[],
    metadata?: MetadataMap
): Mapping[] => {
    const mappings: Mapping[] = [];
    
    sourceCols.forEach(source => {
        let bestMatch: ColumnDef | null = null;
        let bestScore = 0;
        let matchReasons: string[] = [];
        
        // Get source metadata (try by ID first, then by name)
        const srcMeta = metadata?.get(source.id) || metadata?.get(source.name.toLowerCase());
        const srcAssetType = srcMeta?.assetType || detectAssetType(source.name);
        
        targetCols.forEach(target => {
            const reasons: string[] = [];
            
            // Base string similarity
            const jaccard = calculateJaccardSimilarity(source.name, target.name);
            const levenshtein = calculateLevenshteinSimilarity(source.name, target.name);
            let score = (jaccard * 0.5) + (levenshtein * 0.3);
            reasons.push(`String: ${Math.round((jaccard * 0.5 + levenshtein * 0.3) * 100)}%`);
            
            // Exact match bonus
            const isExact = normalize(source.name) === normalize(target.name);
            if (isExact) {
                score *= 1.2;
                reasons.push('Exact match');
            }
            
            // NEW: Asset type matching bonus
            const tgtAssetType = detectAssetType(target.name);
            if (srcAssetType && tgtAssetType && srcAssetType !== 'unknown' && tgtAssetType !== 'unknown') {
                if (srcAssetType === tgtAssetType) {
                    score += 0.15;  // Same asset type = strong signal
                    reasons.push(`Asset: ${srcAssetType}`);
                }
            }
            
            // NEW: Data type compatibility bonus
            if (source.type === target.type) {
                score += 0.05;
            }
            
            // NEW: Semantic type alignment from metadata
            if (srcMeta?.semanticType) {
                const targetSemanticHints = inferSemanticType(target.name, target.type);
                if (targetSemanticHints === srcMeta.semanticType) {
                    score += 0.10;
                    reasons.push(`Semantic: ${srcMeta.semanticType}`);
                }
            }

            if (score > bestScore) {
                bestScore = score;
                bestMatch = target;
                matchReasons = reasons;
            }
        });
        
        if (bestMatch && bestScore > 0.45) {
            mappings.push({
                id: `val_${source.id}_${(bestMatch as ColumnDef).id}`,
                sourceColumnId: source.id,
                targetColumnId: (bestMatch as ColumnDef).id,
                transformation: { type: 'direct' },
                confidence: Math.min(bestScore, 0.99),
                isConfirmed: false,
                algorithm: 'VALENTINA',
                reasons: matchReasons
            });
        }
    });
    return mappings;
};

/**
 * Infer semantic type from column name and data type
 */
const inferSemanticType = (name: string, type: string): string => {
    const n = name.toLowerCase();
    if (n.includes('id') || n.includes('key') || n.includes('code')) return 'identifier';
    if (n.includes('date') || n.includes('time') || n.includes('dt')) return 'date';
    if (n.includes('rate') || n.includes('volume') || n.includes('pressure') || n.includes('temp')) return 'measurement';
    if (n.includes('name') || n.includes('desc') || n.includes('type') || n.includes('status')) return 'categorical';
    if (type === 'NUMBER') return 'measurement';
    return 'unknown';
};

// --- 2. COMA LITE ENHANCED (Trigram + Data Type + Semantic Type) ---

/**
 * COMA ENHANCED - Trigram similarity + Type compatibility + Semantic alignment
 * 
 * Enhancements from research:
 * - Semantic type matching (identifier→identifier, measurement→measurement)
 * - Quality-weighted scoring (higher quality = more reliable)
 * - Range compatibility for numeric columns
 */
export const runComaLite = (
    sourceCols: ColumnDef[], 
    targetCols: ColumnDef[],
    metadata?: MetadataMap
): Mapping[] => {
    const mappings: Mapping[] = [];
    
    sourceCols.forEach(source => {
        let bestMatch: ColumnDef | null = null;
        let bestScore = 0;
        let matchReasons: string[] = [];
        
        const srcTrigrams = getTrigrams(source.name);
        const srcMeta = metadata?.get(source.id) || metadata?.get(source.name.toLowerCase());

        targetCols.forEach(target => {
            const reasons: string[] = [];
            
            // Trigram Similarity (base)
            const tgtTrigrams = getTrigrams(target.name);
            let intersection = 0;
            srcTrigrams.forEach(t => { if (tgtTrigrams.has(t)) intersection++; });
            const union = new Set([...srcTrigrams, ...tgtTrigrams]).size;
            const trigramScore = union > 0 ? intersection / union : 0;
            reasons.push(`Trigram: ${Math.round(trigramScore * 100)}%`);

            // Data Type Compatibility (enhanced)
            let typeScore = 0;
            if (source.type === target.type) {
                typeScore = 1.0;
            } else if ((source.type === 'NUMBER' && target.type === 'STRING') ||
                       (source.type === 'STRING' && target.type === 'NUMBER')) {
                typeScore = 0.3;  // Possible but needs conversion
            }
            
            // NEW: Semantic type alignment from metadata
            let semanticBonus = 0;
            if (srcMeta?.semanticType) {
                const tgtSemanticType = inferSemanticType(target.name, target.type);
                if (tgtSemanticType === srcMeta.semanticType) {
                    semanticBonus = 0.15;
                    reasons.push(`Semantic: ${srcMeta.semanticType}`);
                }
            }
            
            // NEW: Quality weighting - if source has high quality, boost confidence
            let qualityMultiplier = 1.0;
            if (srcMeta?.qualityScore && srcMeta.qualityScore > 0.8) {
                qualityMultiplier = 1.1;
            }

            const totalScore = ((trigramScore * 0.6) + (typeScore * 0.25) + semanticBonus) * qualityMultiplier;

            if (totalScore > bestScore) {
                bestScore = totalScore;
                bestMatch = target;
                matchReasons = reasons;
            }
        });

        if (bestMatch && bestScore > 0.4) {
            mappings.push({
                id: `coma_${source.id}_${(bestMatch as ColumnDef).id}`,
                sourceColumnId: source.id,
                targetColumnId: (bestMatch as ColumnDef).id,
                transformation: { type: 'direct' },
                confidence: Math.min(bestScore, 0.99),
                isConfirmed: false,
                algorithm: 'COMA',
                reasons: matchReasons
            });
        }
    });
    return mappings;
};

// --- 3. DUMAS ENHANCED (Instance-Based + Statistical Distribution) ---

/**
 * DUMAS ENHANCED - Content overlap + Distribution similarity
 * 
 * Enhancements from research (Valentine DistributionBased method):
 * - Statistical distribution matching (min/max/mean/std similarity)
 * - Cardinality ratio comparison
 * - Null percentage alignment
 * - Combined with traditional content overlap
 */
export const runDumas = (
    sourceCols: ColumnDef[], 
    targetCols: ColumnDef[],
    metadata?: MetadataMap
): Mapping[] => {
    const mappings: Mapping[] = [];
    
    sourceCols.forEach(source => {
        if (!source.sampleValues || source.sampleValues.length === 0) return;
        
        let bestMatch: ColumnDef | null = null;
        let bestScore = 0;
        let matchReasons: string[] = [];

        // Create set of tokens from sample data
        const srcTokens = new Set(source.sampleValues.flatMap(v => tokenize(String(v))));
        const srcMeta = metadata?.get(source.id) || metadata?.get(source.name.toLowerCase());

        targetCols.forEach(target => {
            if (!target.sampleValues || target.sampleValues.length === 0) return;
            const reasons: string[] = [];
            
            const tgtTokens = new Set(target.sampleValues.flatMap(v => tokenize(String(v))));
            
            // Content Overlap (original DUMAS)
            const intersection = new Set([...srcTokens].filter(x => tgtTokens.has(x)));
            const union = new Set([...srcTokens, ...tgtTokens]);
            const contentScore = union.size > 0 ? intersection.size / union.size : 0;
            reasons.push(`Content: ${Math.round(contentScore * 100)}%`);
            
            // NEW: Statistical Distribution Similarity
            let statScore = 0;
            if (srcMeta?.statistics && source.type === 'NUMBER' && target.type === 'NUMBER') {
                // Calculate target statistics from sample values
                const tgtNumericValues = target.sampleValues
                    .map(v => parseFloat(String(v)))
                    .filter(n => !isNaN(n));
                
                if (tgtNumericValues.length > 0) {
                    const tgtMin = Math.min(...tgtNumericValues);
                    const tgtMax = Math.max(...tgtNumericValues);
                    const tgtMean = tgtNumericValues.reduce((a, b) => a + b, 0) / tgtNumericValues.length;
                    
                    // Range overlap
                    const srcMin = srcMeta.statistics.min ?? 0;
                    const srcMax = srcMeta.statistics.max ?? 0;
                    const srcMean = srcMeta.statistics.mean ?? 0;
                    
                    const rangeOverlap = calculateRangeOverlap(srcMin, srcMax, tgtMin, tgtMax);
                    const meanSimilarity = 1 - Math.abs(srcMean - tgtMean) / Math.max(Math.abs(srcMean), Math.abs(tgtMean), 1);
                    
                    statScore = (rangeOverlap * 0.6) + (meanSimilarity * 0.4);
                    if (statScore > 0.3) {
                        reasons.push(`Stats: ${Math.round(statScore * 100)}%`);
                    }
                }
            }
            
            // NEW: Cardinality similarity (if available)
            let cardinalityBonus = 0;
            if (srcMeta?.statistics?.distinctCount) {
                const srcCardinality = srcMeta.statistics.distinctCount;
                const tgtCardinality = new Set(target.sampleValues.map(String)).size;
                const cardinalityRatio = Math.min(srcCardinality, tgtCardinality) / Math.max(srcCardinality, tgtCardinality);
                if (cardinalityRatio > 0.7) {
                    cardinalityBonus = 0.05;
                }
            }
            
            // Combined score: 50% content, 40% statistics, 10% cardinality
            const totalScore = (contentScore * 0.5) + (statScore * 0.4) + cardinalityBonus;

            if (totalScore > bestScore) {
                bestScore = totalScore;
                bestMatch = target;
                matchReasons = reasons;
            }
        });

        if (bestMatch && bestScore > 0.2) {
            mappings.push({
                id: `dumas_${source.id}_${(bestMatch as ColumnDef).id}`,
                sourceColumnId: source.id,
                targetColumnId: (bestMatch as ColumnDef).id,
                transformation: { type: 'direct' },
                confidence: Math.min(bestScore, 0.99),
                isConfirmed: false,
                algorithm: 'DUMAS',
                reasons: matchReasons
            });
        }
    });
    return mappings;
};

/**
 * Calculate overlap between two numeric ranges
 */
const calculateRangeOverlap = (min1: number, max1: number, min2: number, max2: number): number => {
    const range1 = max1 - min1;
    const range2 = max2 - min2;
    if (range1 === 0 || range2 === 0) return 0;
    
    const overlapStart = Math.max(min1, min2);
    const overlapEnd = Math.min(max1, max2);
    const overlap = Math.max(0, overlapEnd - overlapStart);
    
    return overlap / Math.max(range1, range2);
};

// --- 4. EMBDI (Vector Embedding) ---

/**
 * Helper to get embeddings for a list of columns, respecting cached values.
 */
const resolveEmbeddings = async (cols: ColumnDef[]): Promise<number[][]> => {
    const resultEmbeddings: number[][] = new Array(cols.length).fill([]);
    
    // Identify which columns need fetching
    const indicesToFetch: number[] = [];
    const textsToFetch: string[] = [];

    cols.forEach((col, idx) => {
        if (col.embedding && col.embedding.length > 0) {
            resultEmbeddings[idx] = col.embedding;
        } else {
            indicesToFetch.push(idx);
            textsToFetch.push(`${col.name}: ${col.sampleValues.join(', ')}`);
        }
    });

    if (indicesToFetch.length > 0) {
        console.log(`EmbDI: Fetching ${indicesToFetch.length} new embeddings...`);
        const fetched = await getColumnEmbeddings(textsToFetch);
        
        fetched.forEach((embedding, i) => {
            const originalIdx = indicesToFetch[i];
            resultEmbeddings[originalIdx] = embedding;
            // Write back to column definition for PERSISTENCE
            cols[originalIdx].embedding = embedding;
        });
    }

    return resultEmbeddings;
};

// --- 6. ENTERPRISE MAPPER (Hybrid Knowledge Graph + Schema) ---

/**
 * Run the Enterprise Mapper which combines:
 * - Schema knowledge from canonicalSchemas.json
 * - Generated metadata from Knowledge Graph
 * - Multiple matching algorithms
 * - Weighted voting ensemble
 */
export const runEnterpriseMapper = (
    sourceCols: ColumnDef[],
    targetSchemaId: string,
    knowledgeGraph?: EnhancedKnowledgeGraph
): Mapping[] => {
    console.log(`🏢 Enterprise Mapper: Analyzing ${sourceCols.length} columns against schema "${targetSchemaId}"`);
    
    const mappings: Mapping[] = [];
    
    // Run enterprise mapping for each source column
    for (const sourceCol of sourceCols) {
        const results = analyzeColumnMapping(sourceCol, targetSchemaId, knowledgeGraph);
        
        if (results.length === 0) continue;
        
        // Get the best match
        const best = results[0];
        
        // Convert EnterpriseMatchResult to Mapping
        const mapping: Mapping = {
            id: `enterprise_${sourceCol.id}_${best.targetColumnId}`,
            sourceColumnId: sourceCol.id,
            targetColumnId: best.targetColumnId,
            transformation: best.transformation,
            confidence: best.calibratedConfidence,
            isConfirmed: best.isAutoAccepted,
            algorithm: 'ENTERPRISE',  // Use ENTERPRISE algorithm type
            reasons: [
                best.primaryReason,
                `Enterprise: ${best.voteCount} methods voted (${Math.round(best.agreementScore * 100)}% agreement)`,
                `Confidence: ${best.confidenceLevel}`,
                ...(best.requiresConversion ? [`⚠️ Requires conversion: ${best.transformation.description}`] : []),
                ...(best.hasConflict ? [`⚠️ Conflict with: ${best.conflictWith}`] : [])
            ]
        };
        
        mappings.push(mapping);
        
        // Log high-confidence matches
        if (best.calibratedConfidence > 0.7) {
            console.log(`  ✅ ${sourceCol.name} → ${best.targetColumnName} (${Math.round(best.calibratedConfidence * 100)}%)`);
        }
    }
    
    console.log(`🏢 Enterprise Mapper: Generated ${mappings.length} mappings`);
    return mappings;
};

export const runEmbDI = async (sourceCols: ColumnDef[], targetCols: ColumnDef[]): Promise<Mapping[]> => {
    const mappings: Mapping[] = [];
    
    // Smart fetch: use cached embeddings if available, fetch only what is needed
    const sourceVecs = await resolveEmbeddings(sourceCols);
    const targetVecs = await resolveEmbeddings(targetCols);

    if (sourceVecs.length !== sourceCols.length || targetVecs.length !== targetCols.length) return [];

    sourceCols.forEach((source, i) => {
        let bestMatch: ColumnDef | null = null;
        let bestScore = 0;
        
        targetCols.forEach((target, j) => {
            const score = cosineSimilarity(sourceVecs[i], targetVecs[j]);
            if (score > bestScore) {
                bestScore = score;
                bestMatch = target;
            }
        });

        if (bestMatch && bestScore > 0.6) {
             mappings.push({
                id: `embdi_${source.id}_${(bestMatch as ColumnDef).id}`,
                sourceColumnId: source.id,
                targetColumnId: (bestMatch as ColumnDef).id,
                transformation: { type: 'direct' },
                confidence: bestScore,
                isConfirmed: false,
                algorithm: 'EMBDI',
                reasons: [`Vector Similarity: ${Math.round(bestScore * 100)}%`]
            });
        }
    });

    return mappings;
};

// --- ORCHESTRATOR ---

/**
 * ENHANCED ORCHESTRATOR
 * 
 * Now passes Knowledge Graph metadata to ALL methods:
 * - Valentina: Asset type + Semantic type hints
 * - COMA: Semantic type + Quality weighting
 * - DUMAS: Statistical distribution similarity
 * - Gemini: Full metadata context in prompt
 * - Enterprise: Full KG integration
 */
export const runAutoMappingStrategies = async (
  sourceCols: ColumnDef[], 
  targetCols: ColumnDef[],
  strategies: Record<string, boolean>,
  options?: {
    targetSchemaId?: string;
    knowledgeGraph?: EnhancedKnowledgeGraph;
    useEnterprise?: boolean;
    sourceTableId?: string;  // For Gemini metadata lookup
  }
): Promise<Mapping[]> => {
    const allResults: Mapping[] = [];
    const collectedMappings: Mapping[] = [];
    
    // BUILD METADATA CONTEXT from Knowledge Graph
    const metadata = buildMetadataMap(options?.knowledgeGraph);
    const hasMetadata = metadata.size > 0;
    
    if (hasMetadata) {
        console.log(`📊 Metadata context available for ${metadata.size} columns`);
    }

    // NEW: Enterprise Mapper (if schema ID available)
    if (options?.useEnterprise && options?.targetSchemaId) {
        console.log("🏢 Running Enterprise Mapper...");
        const res = runEnterpriseMapper(
            sourceCols, 
            options.targetSchemaId, 
            options.knowledgeGraph
        );
        allResults.push(...res);
        collectedMappings.push(...res);
    }

    if (strategies.useValentina) {
        console.log("Running Valentina" + (hasMetadata ? " (with metadata)" : "") + "...");
        const res = runValentinaHeuristic(sourceCols, targetCols, metadata);
        allResults.push(...res);
        collectedMappings.push(...res);
    }

    if (strategies.useComa) {
        console.log("Running COMA Lite" + (hasMetadata ? " (with metadata)" : "") + "...");
        const res = runComaLite(sourceCols, targetCols, metadata);
        allResults.push(...res);
        collectedMappings.push(...res);
    }

    if (strategies.useDumas) {
        console.log("Running Dumas" + (hasMetadata ? " (with statistics)" : "") + "...");
        const res = runDumas(sourceCols, targetCols, metadata);
        allResults.push(...res);
        collectedMappings.push(...res);
    }

    if (strategies.useEmbDI) {
        console.log("Running EmbDI...");
        const res = await runEmbDI(sourceCols, targetCols);
        allResults.push(...res);
        collectedMappings.push(...res);
    }

    if (strategies.useGemini) {
        console.log("Running Gemini" + (hasMetadata ? " (with rich metadata)" : "") + "...");
        // Pass metadata to Gemini via enhanced function
        const res = await generateGeminiMappingsEnhanced(
            sourceCols, 
            targetCols,
            options?.sourceTableId,
            options?.knowledgeGraph
        );
        allResults.push(...res);
        collectedMappings.push(...res);
    }

    return allResults;
};
