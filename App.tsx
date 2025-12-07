import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { FileUpload } from './components/FileUpload';
import { MappingCanvas } from './components/MappingCanvas';
import { SqlPreview } from './components/SqlPreview';
// UnifiedPreview removed per request; SQL workflows cover needs
import { DataExplorerModal } from './components/DataExplorerModal';
import { KnowledgeMapGraph } from './components/KnowledgeMapGraph';
import { SchemaSelector } from './components/SchemaSelector';
import { EnterpriseSchemaSelector } from './components/EnterpriseSchemaSelector';
// PipelineRunner removed with Auto Pipeline feature
import { InteractivePipelineEditor } from './components/InteractivePipelineEditor';
import { IntegratedInsightsPanel } from './components/IntegratedInsightsPanel';
import { BackendStatus } from './components/BackendStatus';
import { TableDef, Mapping, AtelierProject, GraphData } from './types';
import { runAutoMappingStrategies } from './services/mappingEngine';
import { runDeepPrimaryKeyScan } from './services/csvService';
import { hydrateGraph } from './services/graphService';
import { schemaRegistry } from './services/schemaRegistry';
import { EnhancedKnowledgeGraph, enterpriseKnowledgeGraphBuilder } from './services/enterpriseKnowledgeGraph';
import { generateMetadata, TableMetadata } from './services/metadataService';
import { 
  IntegratedAnalyticsEngine, 
  IntegratedAnalyticsResult,
  SmartRecommendation 
} from './services/integratedAnalytics';
import { Layers, ChevronRight, Boxes, Download, Upload, Save, Network, Loader, Wand2, Rocket, Settings2, Brain, Sparkles, Zap, Activity, FileCode } from 'lucide-react';

enum Step {
  UPLOAD = 'UPLOAD',
  SCHEMA = 'SCHEMA',
  MAP = 'MAP',
  GRAPH = 'GRAPH',
  INSIGHTS = 'INSIGHTS',
  PREVIEW = 'PREVIEW'
}

const App: React.FC = () => {
  const [step, setStep] = useState<Step>(Step.UPLOAD);
  const [sourceTables, setSourceTables] = useState<TableDef[]>([]);
  const [targetTable, setTargetTable] = useState<TableDef | null>(null);
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [columnNotes, setColumnNotes] = useState<Record<string, string>>({});
  const [processingStatus, setProcessingStatus] = useState('');
  const [exploringTable, setExploringTable] = useState<TableDef | null>(null);
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], links: [] });
  const [isGraphLoading, setIsGraphLoading] = useState(false);
  const [selectedSchemaId, setSelectedSchemaId] = useState<string | null>(null);
  // Auto Pipeline modal/state removed
  const [showInteractivePipeline, setShowInteractivePipeline] = useState(false);
  const [useEnterpriseAnalysis, setUseEnterpriseAnalysis] = useState(true);
  const [sourceDataCache, setSourceDataCache] = useState<Record<string, any[][]>>({});
  
  // Enhanced Knowledge Graph for metadata-enriched mapping
  const [enhancedKnowledgeGraph, setEnhancedKnowledgeGraph] = useState<EnhancedKnowledgeGraph | null>(null);
  
  // Integrated Analytics State
  const [integratedResult, setIntegratedResult] = useState<IntegratedAnalyticsResult | null>(null);
  const [smartRecommendations, setSmartRecommendations] = useState<SmartRecommendation[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [showInsightsPanel, setShowInsightsPanel] = useState(false);

  // Proactively build knowledge graph when source data is loaded
  useEffect(() => {
    const buildEnhancedGraph = async () => {
      if (sourceTables.length === 0 || Object.keys(sourceDataCache).length === 0) return;
      
      // Check if all tables have cached data
      const allTablesHaveData = sourceTables.every(t => sourceDataCache[t.id]?.length > 0);
      if (!allTablesHaveData) return;
      
      console.log('🏗️ Building enhanced knowledge graph proactively...');
      
      try {
        // Generate metadata for each table
        const metadata: TableMetadata[] = sourceTables.map(table => {
          const rows = sourceDataCache[table.id] || [];
          const headers = table.columns.map(c => c.name);
          return generateMetadata(table.id, table.name, table.name, headers, rows);
        });

        // Build metadata map
        const metadataMap = new Map<string, TableMetadata>();
        metadata.forEach(m => metadataMap.set(m.tableId, m));
        
        // Build data map
        const dataMap = new Map<string, Record<string, any>[]>();
        sourceTables.forEach(table => {
          const rows = sourceDataCache[table.id] || [];
          const headers = table.columns.map(c => c.name);
          const records = rows.map(row => {
            const record: Record<string, any> = {};
            headers.forEach((h, i) => { record[h] = row[i]; });
            return record;
          });
          dataMap.set(table.id, records);
        });
        
        // Build enhanced knowledge graph
        const enhanced = await enterpriseKnowledgeGraphBuilder.build(
          sourceTables,
          metadataMap,
          dataMap
        );
        console.log('✅ Enhanced knowledge graph ready:', enhanced.nodes.length, 'nodes');
        setEnhancedKnowledgeGraph(enhanced);
      } catch (error) {
        console.error('Failed to build enhanced knowledge graph:', error);
      }
    };
    
    buildEnhancedGraph();
  }, [sourceTables, sourceDataCache]);

  const handleSourceUpload = (tables: TableDef[]) => {
    setSourceTables(prev => [...prev, ...tables]);
    
    // Cache source data for enterprise analysis
    tables.forEach(table => {
      if (table.file) {
        const reader = new FileReader();
        reader.onload = (e) => {
          const text = e.target?.result as string;
          const lines = text.split('\n').filter(l => l.trim());
          const rows = lines.slice(1).map(line => {
            // Simple CSV parsing
            const values: string[] = [];
            let current = '';
            let inQuotes = false;
            for (const char of line) {
              if (char === '"') inQuotes = !inQuotes;
              else if (char === ',' && !inQuotes) {
                values.push(current.trim());
                current = '';
              } else {
                current += char;
              }
            }
            values.push(current.trim());
            return values;
          });
          setSourceDataCache(prev => ({ ...prev, [table.id]: rows }));
        };
        reader.readAsText(table.file);
      }
    });
  };

  const handleTargetUpload = (table: TableDef) => {
    setTargetTable(table);
  };

  const handleSchemaSelect = (schemaId: string, targetTable: TableDef) => {
    // If changing schema, clear existing mappings to avoid conflicts
    if (selectedSchemaId !== schemaId) {
        setMappings([]);
    }
    setSelectedSchemaId(schemaId);
    setTargetTable(targetTable);
  };

  const handleAutoMapFromSchema = (newMappings: Mapping[]) => {
    setMappings(prev => {
      const confirmed = prev.filter(m => m.isConfirmed);
      return [...confirmed, ...newMappings];
    });
    setStep(Step.MAP);
  };

  const handleRemoveSourceTable = (id: string) => {
      setSourceTables(prev => prev.filter(t => t.id !== id));
      setMappings(prev => prev.filter(m => {
          const sourceCol = sourceTables.find(t => t.id === id)?.columns.find(c => c.id === m.sourceColumnId);
          return !sourceCol; 
      }));
  };

  const handleRemoveTargetTable = () => {
      setTargetTable(null);
      setMappings([]);
  };

  const handleInspectTable = (tableId: string) => {
      const table = sourceTables.find(t => t.id === tableId) || (targetTable?.id === tableId ? targetTable : null);
      setExploringTable(table);
  };

  const handleRunStrategies = async (strategies: Record<string, boolean>) => {
    if (!targetTable || sourceTables.length === 0) return;
    
    setProcessingStatus('Initializing...');
    setMappings(prev => prev.filter(m => m.isConfirmed));

    try {
        for (let i = 0; i < sourceTables.length; i++) {
            const table = sourceTables[i];
            setProcessingStatus(`Analyzing ${table.name}...`);
            
            // Pass enterprise options including knowledge graph for metadata-enriched mapping
            const newMappings = await runAutoMappingStrategies(
                table.columns, 
                targetTable.columns, 
                strategies,
                {
                    targetSchemaId: selectedSchemaId || undefined,
                    useEnterprise: strategies.useEnterprise,
                    knowledgeGraph: enhancedKnowledgeGraph || undefined,  // Pass KG for metadata enrichment
                    sourceTableId: table.id,  // For metadata lookup
                }
            );

            setMappings(prev => {
                const confirmed = prev.filter(m => m.isConfirmed);
                const existingUnconfirmed = prev.filter(m => 
                    !m.isConfirmed && 
                    getSourceTableId(m.sourceColumnId, sourceTables) !== table.id
                );
                return [...confirmed, ...existingUnconfirmed, ...newMappings];
            });
        }
    } catch (e) {
        console.error("Auto map failed", e);
    } finally {
        setProcessingStatus('');
    }
  };

  const handleDeepScan = async (tableId: string) => {
      const table = sourceTables.find(t => t.id === tableId);
      if (!table) return;

      try {
          const pk = await runDeepPrimaryKeyScan(table);
          
          setSourceTables(prev => prev.map(t => {
              if (t.id === tableId) {
                  return { ...t, primaryKey: pk };
              }
              return t;
          }));
      } catch (e) {
          console.error("Deep scan failed", e);
      }
  };

  const handleTogglePrimaryKey = (tableId: string, colName: string) => {
      setSourceTables(prev => prev.map(t => {
          if (t.id === tableId) {
              const currentPK = t.primaryKey || [];
              
              if (currentPK.includes(colName)) {
                  // Remove from Composite Key (Correcting a mistake)
                  return { ...t, primaryKey: currentPK.filter(c => c !== colName) };
              } else {
                  // Add to Composite Key (Building multi-column PK)
                  return { ...t, primaryKey: [...currentPK, colName] };
              }
          }
          return t;
      }));
  };

  // --- Graph Hydration (Ingestion Layer) ---
  useEffect(() => {
    if (step === Step.GRAPH) {
        // Module 1: Graph Ingestion
        // Async because it fetches vector embeddings for RAG
        const loadGraph = async () => {
            setIsGraphLoading(true);
            try {
                const data = await hydrateGraph(sourceTables, targetTable, mappings);
                setGraphData(data);
            } catch (e) {
                console.error("Failed to hydrate graph", e);
            } finally {
                setIsGraphLoading(false);
            }
        };
        loadGraph();
    }
  }, [step, sourceTables, targetTable, mappings]);

  // Handler for creating mappings directly from the Graph View
  const handleGraphLink = (sourceId: string, targetId: string) => {
      setMappings(prev => {
          // Check if exists
          if (prev.some(m => m.sourceColumnId === sourceId && m.targetColumnId === targetId)) {
              return prev;
          }
          
          const newMapping: Mapping = {
              id: `graph_${sourceId}_${targetId}_${Date.now()}`,
              sourceColumnId: sourceId,
              targetColumnId: targetId,
              transformation: { type: 'direct' },
              confidence: 1.0,
              isConfirmed: true,
              algorithm: 'EMBDI', // Graph links are essentially vector matches
              reasons: ['Linked via Semantic Hub']
          };
          
          return [...prev, newMapping];
      });
  };

  // --- Integrated Analytics Handler ---
  const runIntegratedAnalysis = async () => {
    if (sourceTables.length === 0) return;
    
    setIsAnalyzing(true);
    try {
      const engine = new IntegratedAnalyticsEngine();
      
      // Convert cached data to Map format
      const rawData = new Map<string, any[][]>();
      Object.entries(sourceDataCache).forEach(([tableId, data]) => {
        rawData.set(tableId, data as any[][]);
      });
      
      const result = await engine.runIntegratedAnalysis(
        sourceTables,
        rawData,
        mappings,
        targetTable || undefined
      );
      
      setIntegratedResult(result);
      setSmartRecommendations(engine.generateSmartRecommendations());
      setShowInsightsPanel(true);
      
      console.log('[App] Integrated analysis complete:', result);
    } catch (error) {
      console.error('[App] Integrated analysis failed:', error);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Auto-run analysis when navigating to Insights step
  useEffect(() => {
    if (step === Step.INSIGHTS && !integratedResult && !isAnalyzing) {
      console.log('[App] Auto-running integrated analysis...');
      runIntegratedAnalysis();
    }
  }, [step, integratedResult, isAnalyzing]);

  // Handler for applying recommendations
  const handleApplyRecommendation = (rec: SmartRecommendation) => {
    console.log('[App] Applying recommendation:', rec);
    
    // Handle different recommendation types
    switch (rec.type) {
      case 'join_key':
        // Could open pipeline editor with suggested joins
        setShowInteractivePipeline(true);
        break;
      case 'mapping':
        // Could auto-confirm suggested mappings
        break;
      case 'cleaning':
        // Open PySpark pipeline editor for cleaning steps
        setShowInteractivePipeline(true);
        break;
    }
  };

  // --- Save / Load Logic ---

  const handleSaveProject = () => {
      // Sanitize Source Tables to remove File objects (Circular Ref fix)
      const cleanSourceTables = sourceTables.map(({ file, ...rest }) => rest);

      const projectData: AtelierProject = {
          version: "1.2", // Bump version for Graph Persistence
          timestamp: new Date().toISOString(),
          sourceTables: cleanSourceTables,
          targetTable: targetTable,
          mappings: mappings,
          columnNotes: columnNotes
      };

      const jsonString = JSON.stringify(projectData, null, 2);

      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `atelier_project_${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
  };

  const handleExportPlatformConfig = () => {
      if (!targetTable) return;

      const config = {
          sources: sourceTables.map(source => {
              const sourceMappings = mappings.filter(m => {
                  const col = source.columns.find(c => c.id === m.sourceColumnId);
                  return !!col;
              });

              const mappingObj: Record<string, string> = {};
              sourceMappings.forEach(m => {
                  const targetCol = targetTable.columns.find(c => c.id === m.targetColumnId);
                  const sourceCol = source.columns.find(c => c.id === m.sourceColumnId);
                  
                  if (targetCol && sourceCol) {
                      // Simple transformation logic for MVP
                      let expr = sourceCol.name;
                      if (m.transformation.type === 'unit_conversion' && m.transformation.expression) {
                          expr = `${m.transformation.expression}(${sourceCol.name})`;
                      }
                      mappingObj[targetCol.name] = expr;
                  }
              });

              return {
                  source_id: source.name,
                  domain: targetTable.name, // Assuming target table represents the Canonical Domain
                  mappings: mappingObj
              };
          })
      };

      const jsonString = JSON.stringify(config, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `platform_mapping_config.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
  };

  const handleLoadProject = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
          try {
              const json = JSON.parse(event.target?.result as string) as AtelierProject;
              if (!json.sourceTables || !json.mappings) {
                  alert("Invalid Project File Structure");
                  return;
              }
              setSourceTables(json.sourceTables);
              setTargetTable(json.targetTable);
              setMappings(json.mappings);
              if (json.columnNotes) setColumnNotes(json.columnNotes);
              setStep(Step.MAP);
              e.target.value = '';
          } catch (err) {
              console.error("Load error", err);
              alert("Failed to load project file. Check format.");
          }
      };
      reader.readAsText(file);
  };

  const getSourceTableId = (colId: string, tables: TableDef[]): string | undefined => {
      const table = tables.find(t => t.columns.some(c => c.id === colId));
      return table?.id;
  };

  const canProceedToMap = sourceTables.length > 0 && targetTable !== null;

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-slate-200 font-sans selection:bg-blue-500/30">
      <header className="h-14 border-b border-slate-800 flex items-center justify-between px-6 bg-slate-950 z-50">
        <div className="flex items-center gap-3">
           <div className="bg-gradient-to-br from-blue-600 to-indigo-600 p-1.5 rounded-lg shadow-lg shadow-indigo-500/20 text-white">
             <Boxes size={20} />
           </div>
           <div>
               <h1 className="text-lg font-bold tracking-tight text-white leading-none">Data Atelier</h1>
               <p className="text-[10px] text-slate-500 font-medium tracking-widest uppercase">Enterprise Schema Matcher</p>
           </div>
           {/* Backend Status Indicator */}
           <BackendStatus />
        </div>
        
        <div className="flex items-center bg-slate-900 p-1 rounded-lg border border-slate-800 shadow-inner">
            <button 
                onClick={() => setStep(Step.UPLOAD)}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md transition-all ${step === Step.UPLOAD ? 'bg-slate-800 text-white shadow-sm border border-slate-700' : 'text-slate-500 hover:text-slate-300'}`}
            >
                1. Sources
            </button>
             <ChevronRight size={14} className="text-slate-800" />
            <button 
                onClick={() => sourceTables.length > 0 && setStep(Step.SCHEMA)}
                disabled={sourceTables.length === 0}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md transition-all ${step === Step.SCHEMA ? 'bg-purple-600 text-white shadow-lg shadow-purple-900/20' : 'text-slate-500 hover:text-slate-300 disabled:opacity-30'}`}
            >
                <Wand2 size={14} /> 2. Schema
            </button>
             <ChevronRight size={14} className="text-slate-800" />
            <button 
                onClick={() => canProceedToMap && setStep(Step.MAP)}
                disabled={!canProceedToMap}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md transition-all ${step === Step.MAP ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/20' : 'text-slate-500 hover:text-slate-300 disabled:opacity-30'}`}
            >
                3. Canvas
            </button>
            <ChevronRight size={14} className="text-slate-800" />
            <button 
                onClick={() => canProceedToMap && setStep(Step.GRAPH)}
                disabled={!canProceedToMap}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md transition-all ${step === Step.GRAPH ? 'bg-amber-600 text-white shadow-lg shadow-amber-900/20' : 'text-slate-500 hover:text-slate-300 disabled:opacity-30'}`}
            >
                <Network size={14} /> 4. Graph
            </button>
            <ChevronRight size={14} className="text-slate-800" />
            <button 
                onClick={() => canProceedToMap && setStep(Step.INSIGHTS)}
                disabled={!canProceedToMap}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md transition-all ${step === Step.INSIGHTS ? 'bg-pink-600 text-white shadow-lg shadow-pink-900/20' : 'text-slate-500 hover:text-slate-300 disabled:opacity-30'}`}
            >
                <Zap size={14} /> 5. Insights
            </button>
            <button 
                onClick={() => setStep(Step.PREVIEW)}
                disabled={mappings.length === 0}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-md transition-all ${step === Step.PREVIEW ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-900/20' : 'text-slate-500 hover:text-slate-300 disabled:opacity-30'}`}
            >
                6. SQL
            </button>
            <ChevronRight size={14} className="text-slate-800" />
            {/* Unify step removed */}
        </div>

        <div className="flex items-center gap-4">
           {/* PYSPARK PIPELINE BUTTON */}
           <button
             onClick={() => setShowInteractivePipeline(true)}
             disabled={sourceTables.length === 0 || !targetTable}
             className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:from-gray-600 disabled:to-gray-600 rounded-lg text-white text-sm font-semibold shadow-lg shadow-purple-900/30 transition-all disabled:shadow-none"
             title="Generate PySpark Pipeline Code"
           >
             <FileCode size={16} /> PySpark Pipeline
           </button>

           {/* Auto Pipeline button removed per request */}

           <div className="text-xs flex items-center gap-2 text-slate-500 border-l border-slate-800 pl-4">
              <button 
                onClick={handleSaveProject}
                disabled={sourceTables.length === 0}
                className="flex items-center gap-1.5 text-slate-400 hover:text-blue-400 transition-colors disabled:opacity-30"
                title="Save Project to JSON"
              >
                  <Save size={14} /> Save
              </button>
              
              <label className="flex items-center gap-1.5 text-slate-400 hover:text-emerald-400 transition-colors cursor-pointer ml-2">
                  <Upload size={14} /> Load
                  <input type="file" accept=".json" onChange={handleLoadProject} className="hidden" />
              </label>

              <button 
                onClick={handleExportPlatformConfig}
                disabled={mappings.length === 0}
                className="flex items-center gap-1.5 text-slate-400 hover:text-amber-400 transition-colors disabled:opacity-30 ml-2"
                title="Export Config for Spark/NiFi"
              >
                  <Download size={14} /> Deploy Config
              </button>
           </div>
        </div>
      </header>

      <main className="flex-1 overflow-hidden relative">
         {step === Step.UPLOAD && (
            <div className="h-full flex items-center justify-center bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-black">
                <FileUpload 
                    onSourceUpload={handleSourceUpload} 
                    onTargetUpload={handleTargetUpload} 
                    sourceTables={sourceTables}
                    targetTable={targetTable}
                    onRemoveSource={handleRemoveSourceTable}
                    onRemoveTarget={handleRemoveTargetTable}
                    onInspect={handleInspectTable}
                />
            </div>
         )}

         {step === Step.SCHEMA && (
            <div className="h-full overflow-auto p-6 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-black">
                <div className="max-w-5xl mx-auto">
                    <div className="mb-6 flex items-center justify-between">
                        <div>
                            <h2 className="text-2xl font-bold text-white mb-2">Select Target Schema</h2>
                            <p className="text-slate-400">
                              {useEnterpriseAnalysis 
                                ? 'Multi-signal analysis using Statistical, Semantic, Structural, Pattern, and Knowledge Graph methods.'
                                : 'AI has analyzed your source files and ranked compatible canonical schemas.'}
                            </p>
                        </div>
                        
                        {/* Analysis Mode Toggle */}
                        <div className="flex items-center gap-3 bg-slate-900 p-1.5 rounded-xl border border-slate-800">
                          <button
                            onClick={() => setUseEnterpriseAnalysis(false)}
                            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                              !useEnterpriseAnalysis 
                                ? 'bg-purple-600 text-white shadow-lg shadow-purple-900/30' 
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Sparkles size={16} />
                            AI Only
                          </button>
                          <button
                            onClick={() => setUseEnterpriseAnalysis(true)}
                            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                              useEnterpriseAnalysis 
                                ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-900/30' 
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            <Brain size={16} />
                            Enterprise Analysis
                          </button>
                        </div>
                    </div>
                    
                    {useEnterpriseAnalysis ? (
                      <EnterpriseSchemaSelector
                        sourceTables={sourceTables}
                        sourceData={sourceDataCache}
                        onSchemaSelect={handleSchemaSelect}
                        onAutoMap={handleAutoMapFromSchema}
                      />
                    ) : (
                      <SchemaSelector
                        sourceTables={sourceTables}
                        onSchemaSelect={handleSchemaSelect}
                        onAutoMap={handleAutoMapFromSchema}
                      />
                    )}
                </div>
            </div>
         )}

         {step === Step.MAP && (
            <MappingCanvas 
                sourceTables={sourceTables}
                targetTable={targetTable}
                mappings={mappings}
                setMappings={setMappings}
                onRunStrategies={handleRunStrategies}
                processingStatus={processingStatus}
                onDeepScan={handleDeepScan}
                columnNotes={columnNotes}
                setColumnNotes={setColumnNotes}
                onInspect={handleInspectTable}
                onTogglePrimaryKey={handleTogglePrimaryKey}
            />
         )}

         {step === Step.GRAPH && (
            <KnowledgeMapGraph 
              sourceTables={sourceTables}
              sourceData={sourceDataCache}
              targetSchemaId={selectedSchemaId || undefined}
              mappings={mappings}
              onEnhancedGraphReady={setEnhancedKnowledgeGraph}
            />
         )}

         {step === Step.INSIGHTS && (
            <div className="h-full flex flex-col bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-black">
              <div className="p-6 border-b border-slate-800">
                <div className="flex items-center justify-between max-w-7xl mx-auto">
                  <div>
                    <h2 className="text-2xl font-bold text-white flex items-center gap-3">
                      <Zap className="text-pink-400" />
                      Integrated Intelligence Hub
                    </h2>
                    <p className="text-slate-400 mt-1">
                      Unified insights from Knowledge Graph + Pipeline Engine + Statistical Analysis
                    </p>
                  </div>
                  <button
                    onClick={runIntegratedAnalysis}
                    disabled={isAnalyzing || sourceTables.length === 0}
                    className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 disabled:from-gray-600 disabled:to-gray-600 rounded-xl text-white font-semibold shadow-lg shadow-pink-900/30 transition-all"
                  >
                    {isAnalyzing ? (
                      <>
                        <Activity className="animate-spin" size={18} />
                        Analyzing...
                      </>
                    ) : (
                      <>
                        <Zap size={18} />
                        Re-analyze
                      </>
                    )}
                  </button>
                </div>
              </div>
              
              <div className="flex-1 overflow-auto p-6">
                <div className="max-w-7xl mx-auto">
                  {isAnalyzing ? (
                    <div className="flex items-center justify-center h-96">
                      <div className="text-center">
                        <div className="w-16 h-16 border-4 border-pink-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                        <p className="text-white text-lg font-semibold">Running Integrated Analysis</p>
                        <p className="text-slate-400">Combining Knowledge Graph + Pipeline + Statistics...</p>
                      </div>
                    </div>
                  ) : (
                    <IntegratedInsightsPanel
                      result={integratedResult}
                      recommendations={smartRecommendations}
                      onApplyRecommendation={handleApplyRecommendation}
                    />
                  )}
                </div>
              </div>
            </div>
         )}

         {step === Step.PREVIEW && targetTable && (
            <SqlPreview 
                sourceTables={sourceTables}
                targetTable={targetTable}
                mappings={mappings}
                columnNotes={columnNotes}
            />
         )}

         {/* UnifiedPreview removed; use SQL Preview or Pipeline Editor */}

         <DataExplorerModal 
            table={exploringTable}
            onClose={() => setExploringTable(null)}
         />

         {/* Autonomous Pipeline Modal removed */}

         {/* Interactive Pipeline Editor Modal */}
         {showInteractivePipeline && (
            <InteractivePipelineEditor
              sourceTables={sourceTables}
              targetSchema={targetTable}
              onClose={() => setShowInteractivePipeline(false)}
            />
         )}


      </main>
    </div>
  );
};

export default App;
