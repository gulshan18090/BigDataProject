
import { GoogleGenAI, Type } from "@google/genai";
import { ColumnDef, Mapping, Transformation } from '../types';
import { schemaRegistry, SchemaDefinition, TableRelationship } from './schemaRegistry';
import { tableMetadataStore, TableMetadata } from './csvService';
import { ColumnMetadata } from './metadataService';
import { EnhancedKnowledgeGraph, EnhancedGraphNode } from './enterpriseKnowledgeGraph';

const apiKey = process.env.API_KEY || ''; 
const ai = new GoogleGenAI({ apiKey });

// --- Helper: Build Rich Column Description for AI ---

const buildColumnDescription = (col: ColumnDef, metadata?: ColumnMetadata): string => {
  const parts: string[] = [];
  
  // Basic info
  parts.push(`${col.name} (Type: ${col.type})`);
  
  if (metadata) {
    // AI-generated description from metadata service
    parts.push(`[AI Analysis: ${metadata.aiDescription}]`);
    
    // Semantic type hint
    if (metadata.semanticType.type !== 'unknown') {
      parts.push(`[Semantic: ${metadata.semanticType.type}, Domain: ${metadata.semanticType.domain}]`);
      if (metadata.semanticType.unit) {
        parts.push(`[Unit: ${metadata.semanticType.unit}]`);
      }
      if (metadata.semanticType.suggestedCanonicalColumn) {
        parts.push(`[Suggested Canonical: ${metadata.semanticType.suggestedCanonicalColumn}]`);
      }
    }
    
    // Statistics for numeric
    if (metadata.statistics) {
      parts.push(`[Stats: min=${metadata.statistics.min}, max=${metadata.statistics.max}, mean=${metadata.statistics.mean}, std=${metadata.statistics.std}]`);
    }
    
    // Categorical info
    if (metadata.categorical && metadata.categorical.topValues.length > 0) {
      const topVals = metadata.categorical.topValues.slice(0, 3).map(v => v.value).join(', ');
      parts.push(`[Top Values: ${topVals}]`);
    }
    
    // Patterns
    if (metadata.patterns.length > 0) {
      parts.push(`[Patterns: ${metadata.patterns.map(p => p.pattern).join(', ')}]`);
    }
    
    // Quality warnings
    if (metadata.quality.nullPercentage > 10) {
      parts.push(`[WARNING: ${metadata.quality.nullPercentage}% nulls]`);
    }
  } else {
    // Fallback to basic sample values
    parts.push(`Samples: ${col.sampleValues.slice(0, 5).join(', ')}`);
  }
  
  return parts.join(' ');
};

// --- 1. Generative Logic (For "Gemini" Strategy) ---

export const generateGeminiMappings = async (
  sourceColumns: ColumnDef[],
  targetColumns: ColumnDef[],
  sourceTableId?: string
): Promise<Mapping[]> => {
  if (!apiKey) {
    console.warn("No API Key found for Gemini.");
    return [];
  }

  // Get rich metadata if available
  const tableMetadata = sourceTableId ? tableMetadataStore.get(sourceTableId) : null;
  const metadataMap = new Map<string, ColumnMetadata>();
  if (tableMetadata) {
    tableMetadata.columns.forEach(cm => metadataMap.set(cm.columnName, cm));
  }

  // Build enhanced source descriptions
  const sourceList = sourceColumns.map(c => {
    const meta = metadataMap.get(c.name);
    return `${c.id}: ${buildColumnDescription(c, meta)}`;
  }).join('\n');
  
  const targetList = targetColumns.map(c => `${c.id}: ${c.name} (Type: ${c.type})`).join('\n');

  // Include correlation insights if available
  let correlationHint = '';
  if (tableMetadata && tableMetadata.correlations.strongCorrelations.length > 0) {
    correlationHint = `\n\nStrong Correlations Detected:\n${
      tableMetadata.correlations.strongCorrelations
        .map(c => `- ${c.col1} <-> ${c.col2}: ${c.correlation}`)
        .join('\n')
    }`;
  }

  const prompt = `
    Act as an expert Data Engineer specializing in Oil & Gas and industrial schema matching.
    You have access to RICH METADATA including statistical analysis, semantic types, patterns, and data quality metrics.
    
    Task: Map Source Columns to Target Columns with HIGH PRECISION.
    Context: We are unifying disparate datasets (MDT, DST, Production Logs, PTA, Formation Tests) into a single 'Gold' standard schema.
    
    Source Columns (with Rich Metadata):
    ${sourceList}
    ${correlationHint}

    Target Columns (Canonical Schema):
    ${targetList}

    Rules:
    1. Use SEMANTIC TYPE hints to improve matching (e.g., "pressure_measurement" -> pressure columns).
    2. Use STATISTICAL PROFILES to validate matches (e.g., if source has range 0-100 and looks like percentage, map to percentage column).
    3. Use PATTERN DETECTION to match formats (e.g., EntityId pattern -> entity_id).
    4. Use SUGGESTED CANONICAL hints when provided.
    5. Consider UNIT CONVERSIONS (e.g., bara -> psia, m3 -> stb).
    6. Be CONSERVATIVE - only map if confidence is high. Leave unmapped if uncertain.
    7. Return JSON only.
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sourceId: { type: Type.STRING },
              targetId: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
              transformationHint: { type: Type.STRING },
              reasoning: { type: Type.STRING }
            },
            required: ["sourceId", "targetId", "confidence"]
          }
        }
      }
    });

    const mappingsRaw = JSON.parse(response.text || '[]');
    
    return mappingsRaw.map((m: any) => {
      const trans: Transformation = {
        type: m.transformationHint ? 'unit_conversion' : 'direct',
        description: m.transformationHint || 'Direct Map',
        expression: m.transformationHint ? 'Calculated' : undefined
      };

      return {
        id: `gem_${m.sourceId}_${m.targetId}`,
        sourceColumnId: m.sourceId,
        targetColumnId: m.targetId,
        transformation: trans,
        confidence: m.confidence,
        isConfirmed: false,
        algorithm: 'GEMINI',
        reasons: [m.reasoning || 'Semantic Match']
      };
    });

  } catch (error) {
    console.error("Gemini Mapping Error:", error);
    return [];
  }
};

// --- Helper: Build ENHANCED column description from Knowledge Graph ---

const buildKGColumnDescription = (col: ColumnDef, kgNode?: EnhancedGraphNode): string => {
  const parts: string[] = [];
  
  // Basic info
  parts.push(`${col.name} (Type: ${col.type})`);
  
  if (kgNode) {
    // Asset type from KG
    if (kgNode.assetType && kgNode.assetType !== 'unknown') {
      parts.push(`[Asset Type: ${kgNode.assetType}]`);
    }
    
    // Semantic type from KG
    if (kgNode.semanticType) {
      parts.push(`[Semantic Type: ${kgNode.semanticType}]`);
    }

    // Concept from KG
    if (kgNode.conceptName) {
      parts.push(`[Concept: ${kgNode.conceptName}]`);
    }
    
    // Statistics from KG
    if (kgNode.statistics) {
      const stats = kgNode.statistics;
      const statParts: string[] = [];
      if (stats.min !== undefined) statParts.push(`min=${stats.min.toFixed(2)}`);
      if (stats.max !== undefined) statParts.push(`max=${stats.max.toFixed(2)}`);
      if (stats.mean !== undefined) statParts.push(`mean=${stats.mean.toFixed(2)}`);
      if (stats.std !== undefined) statParts.push(`std=${stats.std.toFixed(2)}`);
      if (stats.distinctCount !== undefined) statParts.push(`distinct=${stats.distinctCount}`);
      if (stats.nullPercentage !== undefined) statParts.push(`nulls=${stats.nullPercentage.toFixed(1)}%`);
      if (statParts.length > 0) {
        parts.push(`[Statistics: ${statParts.join(', ')}]`);
      }
    }
    
    // Quality score from KG
    if (kgNode.qualityScore !== undefined) {
      parts.push(`[Quality: ${Math.round(kgNode.qualityScore * 100)}%]`);
    }
    
    // Hierarchy path (shows context)
    if (kgNode.hierarchyPath && kgNode.hierarchyPath.length > 0) {
      parts.push(`[Hierarchy: ${kgNode.hierarchyPath.join(' → ')}]`);
    }
    
    // Units from KG
    if (kgNode.units) {
      parts.push(`[Unit: ${kgNode.units}]`);
    }
    
    // Valid range from KG
    if (kgNode.validRange) {
      parts.push(`[Valid Range: ${kgNode.validRange.min} - ${kgNode.validRange.max}]`);
    }
  }
  
  // Always include sample values
  if (col.sampleValues && col.sampleValues.length > 0) {
    parts.push(`Samples: ${col.sampleValues.slice(0, 5).join(', ')}`);
  }
  
  return parts.join(' ');
};

// --- ENHANCED Gemini Mappings with Knowledge Graph Context ---

/**
 * GEMINI ENHANCED - Full Knowledge Graph metadata in prompt
 * 
 * Sends to Gemini:
 * - Asset types (entity, zone, sensor, etc.)
 * - Semantic types (identifier, measurement, date, etc.)
 * - Statistical profiles (min/max/mean/std)
 * - Quality scores
 * - Hierarchy paths
 * - Correlations between columns
 */
export const generateGeminiMappingsEnhanced = async (
  sourceColumns: ColumnDef[],
  targetColumns: ColumnDef[],
  sourceTableId?: string,
  knowledgeGraph?: EnhancedKnowledgeGraph,
  targetSchemaId?: string
): Promise<Mapping[]> => {
  if (!apiKey) {
    console.warn("No API Key found for Gemini.");
    return [];
  }

  // Optional: load canonical table context for the TARGET schema (grain, keys, FKs, ontologies)
  let canonicalContext = '';
  if (targetSchemaId) {
    const tableMeta: SchemaDefinition | undefined = schemaRegistry.getTableMetadata(targetSchemaId);
    const relationships: TableRelationship[] = schemaRegistry.getTableRelationships();

    if (tableMeta) {
      const pkText = tableMeta.primaryKeys && tableMeta.primaryKeys.length
        ? tableMeta.primaryKeys.join(', ')
        : 'not explicitly defined';

      const fkText = (tableMeta.foreignKeys || [])
        .map(fk => `- (${fk.columns.join(', ')}) -> ${fk.refTable} (${fk.refColumns.join(', ')})${fk.description ? `: ${fk.description}` : ''}`)
        .join('\n');

      const relText = relationships
        .filter(r => r.leftTable === targetSchemaId || r.rightTable === targetSchemaId)
        .map(r => `- ${r.leftTable} ${r.joinType} JOIN ${r.rightTable} ON [${r.joinKeys.join(', ')}] (${r.description})`)
        .join('\n');

      const ontologyHints: string[] = [];
      if ((tableMeta as any).eventTypeOntology) {
        ontologyHints.push('eventTypeOntology present: use standardized event types to interpret event-related columns.');
      }
      if ((tableMeta as any).testTypeOntology) {
        ontologyHints.push('testTypeOntology present: use test categories (BU, FT, MDT, RFT, Saturn, etc.) to interpret PTA / test columns.');
      }
      if ((tableMeta as any).engineeringLogic) {
        ontologyHints.push('engineeringLogic present: respect engineering formulas and interpretation rules when matching pressure / rate / kh / skin columns.');
      }
      if (tableMeta.linksToOtherTables && tableMeta.linksToOtherTables.length) {
        ontologyHints.push(`linksToOtherTables: ${tableMeta.linksToOtherTables.join(', ')}`);
      }

      canonicalContext = `

Canonical Target Table Context:
- Table ID: ${targetSchemaId}
- Name: ${tableMeta.name}
- Domain: ${tableMeta.domain}
- Role: ${tableMeta.tableRole || 'not specified'}
- Grain: ${tableMeta.grain || 'not specified'}
- Primary Keys: ${pkText}
${fkText ? `- Foreign Keys:\n${fkText}` : ''}
${relText ? `- Declared Table Relationships (join graph):\n${relText}` : ''}
${ontologyHints.length ? `- Ontologies & Engineering Logic:\n  - ${ontologyHints.join('\n  - ')}` : ''}
`;
    }
  }

  // Get rich metadata from BOTH sources
  // 1. From tableMetadataStore (csvService)
  const tableMetadata = sourceTableId ? tableMetadataStore.get(sourceTableId) : null;
  const metadataMap = new Map<string, ColumnMetadata>();
  if (tableMetadata) {
    tableMetadata.columns.forEach(cm => metadataMap.set(cm.columnName, cm));
  }
  
  // 2. From Knowledge Graph (NEW!)
  const kgNodeMap = new Map<string, EnhancedGraphNode>();
  if (knowledgeGraph) {
    knowledgeGraph.nodes
      .filter(n => n.type === 'column')
      .forEach(n => kgNodeMap.set(n.id, n));
  }

  // Build enhanced source descriptions - prioritize KG, fallback to tableMetadata
  const sourceList = sourceColumns.map(c => {
    const kgNode = kgNodeMap.get(c.id);
    const meta = metadataMap.get(c.name);
    
    if (kgNode) {
      return `${c.id}: ${buildKGColumnDescription(c, kgNode)}`;
    } else if (meta) {
      return `${c.id}: ${buildColumnDescription(c, meta)}`;
    } else {
      return `${c.id}: ${c.name} (Type: ${c.type}) Samples: ${c.sampleValues.slice(0, 5).join(', ')}`;
    }
  }).join('\n');
  
  const targetList = targetColumns.map(c => `${c.id}: ${c.name} (Type: ${c.type})`).join('\n');

  // Include correlation insights from BOTH sources
  let correlationHint = '';
  
  // From tableMetadata
  if (tableMetadata && tableMetadata.correlations.strongCorrelations.length > 0) {
    correlationHint = `\n\nStrong Correlations Detected (from profiling):\n${
      tableMetadata.correlations.strongCorrelations
        .map(c => `- ${c.col1} <-> ${c.col2}: ${c.correlation}`)
        .join('\n')
    }`;
  }
  
  // From Knowledge Graph edges
  if (knowledgeGraph) {
    const correlationEdges = knowledgeGraph.edges
      .filter(e => e.relationshipType === 'CORRELATES')
      .slice(0, 10);
    
    if (correlationEdges.length > 0) {
      correlationHint += `\n\nRelationships from Knowledge Graph:\n${
        correlationEdges
          .map(e => `- ${e.source} ${e.relationshipType} ${e.target} (confidence: ${Math.round(e.confidence * 100)}%)`)
          .join('\n')
      }`;
    }
  }

  const prompt = `
    Act as an expert Data Engineer specializing in Oil & Gas and industrial schema matching.
    You have access to RICH METADATA from our Enterprise Knowledge Graph including:
    - Asset Types (entity, zone, sensor, platform, region)
    - Semantic Types (identifier, measurement, date, categorical)
    - Statistical Profiles (min, max, mean, std, distinct count, null percentage)
    - Quality Scores (data completeness and reliability)
    - Hierarchy Paths (showing data lineage and context)
    - Column Correlations (which columns are statistically related)
    
    Task: Map Source Columns to Target Columns with MAXIMUM PRECISION using all available metadata.
    Context: We are unifying disparate Oil & Gas datasets (MDT, DST, Production Logs, PTA, Formation Tests) into a canonical 'Gold' schema.
    
    Source Columns (with RICH Knowledge Graph & Concept Metadata):
    ${sourceList}
    ${correlationHint}

    Target Columns (Canonical Schema):
    ${targetList}

    ${canonicalContext}

    MATCHING RULES (use ALL available signals):
    1. CONCEPT ALIGNMENT: If two columns share the same concept (Oil Rate, Gas Rate, Water Saturation, kh, Skin, Watercut, Allocation Factor, etc.), they are strong mapping candidates.
    2. TABLE ONTOLOGY & GRAIN: Respect tableOntology and tableGrain (ProductionLevel vs PTALevel vs TestLevel vs EventLevel vs ReservoirPropertyLevel vs Dimension; Daily vs Monthly vs Test vs Event vs Static). Do NOT map across incompatible levels (e.g., PTA kh into daily production volume).
    3. ASSET TYPE MATCHING: Match asset types (entity→entity columns, zone→zone columns, sensor→sensor columns).
    4. SEMANTIC TYPE ALIGNMENT: Match semantic types (identifier→identifier, measurement→measurement).
    3. STATISTICAL VALIDATION: Use statistics to validate matches (similar ranges, distributions).
    4. QUALITY-AWARE: Higher quality source columns are more reliable for matching.
    5. HIERARCHY CONTEXT: Use hierarchy paths to understand data context.
    6. TABLE GRAIN & KEYS: Respect the target grain and primary keys; avoid mappings that break the grain (e.g. mixing monthly facts with event-level facts) and prefer mappings that align with join keys.
    7. FOREIGN KEYS & RELATIONSHIPS: Use declared foreign keys and tableRelationships to understand how tables connect.
    8. ONTOLOGIES & ENGINEERING LOGIC: When ontologies or engineeringLogic are present, use them to disambiguate event/test types and to map PTA/pressure/rate/kh/skin/gradient columns correctly.
    9. UNIT CONVERSIONS: Detect when unit conversion is needed (bara→psia, m3→stb).
    10. CORRELATION HINTS: Correlated columns often map to related target columns.
    11. BE CONSERVATIVE: Only map if confidence is HIGH. Leave unmapped if uncertain.
    
    Return JSON array only.
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sourceId: { type: Type.STRING },
              targetId: { type: Type.STRING },
              confidence: { type: Type.NUMBER },
              transformationHint: { type: Type.STRING },
              reasoning: { type: Type.STRING },
              metadataSignals: { type: Type.STRING }  // NEW: which metadata signals contributed
            },
            required: ["sourceId", "targetId", "confidence"]
          }
        }
      }
    });

    const mappingsRaw = JSON.parse(response.text || '[]');
    
    return mappingsRaw.map((m: any) => {
      const trans: Transformation = {
        type: m.transformationHint ? 'unit_conversion' : 'direct',
        description: m.transformationHint || 'Direct Map',
        expression: m.transformationHint ? 'Calculated' : undefined
      };

      const reasons: string[] = [];
      if (m.reasoning) reasons.push(m.reasoning);
      if (m.metadataSignals) reasons.push(`Metadata: ${m.metadataSignals}`);
      if (reasons.length === 0) reasons.push('Semantic Match');

      return {
        id: `gem_${m.sourceId}_${m.targetId}`,
        sourceColumnId: m.sourceId,
        targetColumnId: m.targetId,
        transformation: trans,
        confidence: m.confidence,
        isConfirmed: false,
        algorithm: 'GEMINI',
        reasons
      };
    });

  } catch (error) {
    console.error("Gemini Enhanced Mapping Error:", error);
    return [];
  }
};

// --- 2. Vector Embedding Logic (For "EmbDI" Strategy) ---

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const getColumnEmbeddings = async (texts: string[]): Promise<number[][]> => {
    if (!apiKey) return [];
    
    const BATCH_SIZE = 3; // Conservative batch size to avoid 429
    const DELAY_MS = 500; // Delay between batches
    const results: number[][] = new Array(texts.length).fill([]);

    // Helper to process a chunk
    const processChunk = async (chunkTexts: string[], startIndex: number) => {
        const promises = chunkTexts.map(async (text, i) => {
            try {
                const result = await ai.models.embedContent({
                    model: 'text-embedding-004',
                    contents: text
                });
                return { index: startIndex + i, embedding: result.embeddings?.[0]?.values || [] };
            } catch (e) {
                console.warn(`Failed to embed item ${startIndex + i}`, e);
                return { index: startIndex + i, embedding: [] };
            }
        });
        return Promise.all(promises);
    };

    // Process all chunks sequentially
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        const chunk = texts.slice(i, i + BATCH_SIZE);
        // console.log(`Embedding Batch: ${i} to ${i + chunk.length}`);
        
        const chunkResults = await processChunk(chunk, i);
        
        chunkResults.forEach(res => {
            results[res.index] = res.embedding;
        });

        if (i + BATCH_SIZE < texts.length) {
            await delay(DELAY_MS);
        }
    }

    return results;
};
