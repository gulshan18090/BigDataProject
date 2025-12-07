
import { TableDef, Mapping, GraphData, GraphNode, GraphLink, DataType } from '../types';
import { getColumnEmbeddings } from './geminiService';

// Helper for Cosine Similarity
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
 * MODULE 1: Graph Ingestion (Hydration)
 * Ingests the current Workspace State (Tables + Mappings) into a Graph Structure.
 * Async because it fetches Embeddings for RAG.
 */
export const hydrateGraph = async (
    sourceTables: TableDef[],
    targetTable: TableDef | null,
    mappings: Mapping[]
): Promise<GraphData> => {
    const nodes: GraphNode[] = [];
    const links: GraphLink[] = [];
    const distinctEntities = new Set<string>();

    // --- 1. Process Source Files ---
    for (const table of sourceTables) {
        // Create File Node
        nodes.push({
            id: table.id,
            label: table.name,
            group: 'FILE',
            properties: { rowCount: table.rowCount }
        });

        // 1a. Check which columns already have embeddings (from loaded project)
        // and which ones need fetching.
        const colsNeedingEmbedding = table.columns.filter(c => !c.embedding || c.embedding.length === 0);
        
        if (colsNeedingEmbedding.length > 0) {
            const colTexts = colsNeedingEmbedding.map(c => `${c.name}: ${c.sampleValues.join(', ')}`);
            try {
                // Fetch missing embeddings
                console.log(`Fetching ${colTexts.length} new embeddings for ${table.name}...`);
                const newEmbeddings = await getColumnEmbeddings(colTexts);
                
                // Write back to the column objects so they get saved!
                colsNeedingEmbedding.forEach((col, idx) => {
                    col.embedding = newEmbeddings[idx];
                });
            } catch (e) {
                console.warn(`Failed to fetch embeddings for ${table.name}`, e);
            }
        }

        // Create Column Nodes
        table.columns.forEach((col) => {
            nodes.push({
                id: col.id,
                label: col.name,
                group: 'COLUMN',
                embedding: col.embedding || [], // Use the cached or newly fetched embedding
                properties: { type: col.type, sample: col.sampleValues[0] }
            });

            // Relationship: (:SourceFile)-[:CONTAINS]->(:SourceColumn)
            links.push({
                source: table.id,
                target: col.id,
                type: 'CONTAINS'
            });

            // Relationship: (:SourceFile)-[:HAS_ENTITY_KEY]->(:SourceColumn)
            // Defines the Primary Key topology
            if (table.primaryKey?.includes(col.name)) {
                links.push({
                    source: table.id,
                    target: col.id,
                    type: 'HAS_ENTITY_KEY'
                });
            }
        });

        // === SKELETON GRAPH: ENTITY NODES ===
        // If we captured sample PK entities during parse, map them here.
        if (table.sampleEntities && table.sampleEntities.length > 0) {
            table.sampleEntities.forEach(entityVal => {
                const entityId = `ENTITY_${entityVal}`;
                
                // Only create the node if it doesn't exist yet (Shared Skeleton)
                if (!distinctEntities.has(entityId)) {
                    nodes.push({
                        id: entityId,
                        label: entityVal,
                        group: 'ENTITY',
                        properties: { source: 'PK' }
                    });
                    distinctEntities.add(entityId);
                }

                // Link File to Entity (The Skeleton Connection)
                links.push({
                    source: table.id,
                    target: entityId,
                    type: 'HAS_ENTITY'
                });
            });
        }
    }

    // --- 2. Process Target Concepts (Gold Standard) ---
    if (targetTable) {
        // We also want embeddings for Concepts to enable RAG matching
        const colsNeedingEmbedding = targetTable.columns.filter(c => !c.embedding || c.embedding.length === 0);

        if (colsNeedingEmbedding.length > 0) {
            const conceptTexts = colsNeedingEmbedding.map(c => `${c.name}: ${c.sampleValues.join(', ')} (Gold Standard)`);
            try {
                console.log(`Fetching ${conceptTexts.length} embeddings for Target Schema...`);
                const newEmbeddings = await getColumnEmbeddings(conceptTexts);
                colsNeedingEmbedding.forEach((col, idx) => {
                    col.embedding = newEmbeddings[idx];
                });
            } catch (e) {
                console.warn("Failed to fetch concept embeddings", e);
            }
        }

        targetTable.columns.forEach((col) => {
            nodes.push({
                id: col.id,
                label: col.name,
                group: 'CONCEPT',
                embedding: col.embedding || [],
                properties: { type: col.type }
            });
        });
    }

    // --- 3. Create Edges for Mappings ---
    mappings.forEach(m => {
        if (m.isConfirmed) {
            links.push({
                source: m.sourceColumnId,
                target: m.targetColumnId,
                type: 'MAPS_TO',
                value: m.confidence
            });
        }
    });

    return { nodes, links };
};

/**
 * MODULE 2: RAG-Powered Auto-Mapping
 * Finds similar concepts in the graph using Vector Search.
 * Simulates: CALL db.index.vector.queryNodes(...)
 * 
 * UPDATED: Lowered threshold to 0.60 to be more permissive/helpful
 */
export const findSimilarConcepts = (
    graph: GraphData, 
    sourceColId: string, 
    threshold: number = 0.60
): { concept: GraphNode, score: number }[] => {
    
    const sourceNode = graph.nodes.find(n => n.id === sourceColId);
    if (!sourceNode || !sourceNode.embedding || sourceNode.embedding.length === 0) return [];

    const concepts = graph.nodes.filter(n => n.group === 'CONCEPT' && n.embedding && n.embedding.length > 0);
    
    const matches = concepts.map(concept => ({
        concept,
        score: cosineSimilarity(sourceNode.embedding!, concept.embedding!)
    }));

    return matches
        .filter(m => m.score >= threshold)
        .sort((a, b) => b.score - a.score);
};

/**
 * MODULE 4: The Graph-to-SQL Compiler
 * Uses Graph Topology (Entity Keys) to build JOINs.
 * Robust Implementation: Uses specific Primary Keys per table for the Skeleton Join.
 */
export const compileGraphToSql = (
    sourceTables: TableDef[],
    targetTable: TableDef,
    mappings: Mapping[]
): string => {
    if (sourceTables.length === 0) return '-- No source tables';

    // --- FIX 1: Strict Primary Key Join Strategy ---
    // We check for table-specific PKs. Supports Composite Keys via CONCAT_WS.
    
    const skeletonParts = sourceTables.map(t => {
        const pkCols = t.primaryKey && t.primaryKey.length > 0 ? t.primaryKey : null;
        
        if (pkCols) {
             // Composite Key Logic: concat_ws('_', col1, col2)
             // DuckDB/Postgres safe construction
             const keyExpr = pkCols.length > 1 
                ? `concat_ws('_', ${pkCols.map(c => `"${c}"`).join(', ')})`
                : `"${pkCols[0]}"`;

             return `SELECT ${keyExpr} as _key FROM "${t.name}"`;
        } else {
             // Fallback if no PK is defined (User should set one!)
             // Use DuckDB's internal rowid for consistency
             return `SELECT rowid as _key FROM "${t.name}"`;
        }
    });

    const skeletonCte = `
WITH _Skeleton AS (
    ${skeletonParts.join('\n    UNION\n    ')}
)`;

    let joinClauses = '';
    sourceTables.forEach(tbl => {
        const pkCols = tbl.primaryKey && tbl.primaryKey.length > 0 ? tbl.primaryKey : null;
        
        if (pkCols) {
             // Must match the expression in the CTE logic
             // Here we construct the composite key reference: "Table"."ColA", "Table"."ColB"
             const keyExpr = pkCols.length > 1 
                ? `concat_ws('_', "${tbl.name}".${pkCols.map(c => `"${c}"`).join(`, "${tbl.name}".`)})`
                : `"${tbl.name}"."${pkCols[0]}"`;

             joinClauses += `\n    LEFT JOIN "${tbl.name}" ON _Skeleton._key = ${keyExpr}`;
        } else {
             // Fallback
             joinClauses += `\n    -- WARNING: Table "${tbl.name}" has no Primary Key defined. Falling back to internal rowid.\n    LEFT JOIN "${tbl.name}" ON _Skeleton._key = "${tbl.name}".rowid`;
        }
    });

    // --- FIX 2: Type-Safe Select Clauses ---
    const selectLines = targetTable.columns.map(targetCol => {
        const connectedMappings = mappings.filter(m => m.targetColumnId === targetCol.id && m.isConfirmed);
        connectedMappings.sort((a, b) => b.confidence - a.confidence);

        const coalesces: string[] = [];

        connectedMappings.forEach(mapping => {
            const sourceCol = sourceTables.flatMap(t => t.columns).find(c => c.id === mapping.sourceColumnId);
            
            if (sourceCol) {
                let expr = `"${sourceCol.tableName}"."${sourceCol.name}"`;

                // Only apply Math if BOTH source and target are Numbers
                const isSourceNumeric = sourceCol.type === DataType.NUMBER;
                const isTargetNumeric = targetCol.type === DataType.NUMBER;

                if (isSourceNumeric && isTargetNumeric && mapping.transformation.type === 'unit_conversion') {
                     // Parse the "Calculated" hint. If it's just text, ignore it. 
                     // If it contains a number (e.g. "0.3048"), use it.
                     const rawExpr = mapping.transformation.expression || '';
                     
                     // Extract number from string like "Calculated (0.3048)" or just use 1.0
                     const match = rawExpr.match(/[-+]?[0-9]*\.?[0-9]+/);
                     let factor = '1.0';
                     
                     if (match && !isNaN(Number(match[0]))) {
                         factor = match[0];
                     }

                     expr = `(CAST(${expr} AS DOUBLE) * ${factor})`;
                }
                
                // Logic for String cleanup (e.g., TRIM) could go here
                if (sourceCol.type === DataType.STRING) {
                    expr = `TRIM(${expr})`;
                }

                coalesces.push(expr);
            }
        });

        if (coalesces.length === 0) return `    NULL as "${targetCol.name}"`;
        if (coalesces.length === 1) return `    ${coalesces[0]} as "${targetCol.name}"`;
        return `    COALESCE(${coalesces.join(', ')}) as "${targetCol.name}"`;
    });

    return `-- Generated by Enterprise Graph Compiler
-- Join Topology: Skeleton Spine using Table-Specific Primary Keys (Composite Supported)

${skeletonCte}

SELECT
    _Skeleton._key as "_entity_id",
${selectLines.join(',\n')}
FROM _Skeleton${joinClauses}`;
};
