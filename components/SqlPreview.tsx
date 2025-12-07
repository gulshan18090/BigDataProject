
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { TableDef, Mapping, MappingAlgorithm } from '../types';
import { FileText, Check, BrainCircuit, Vote, Zap, AlertCircle, Filter, GitMerge, Database, Search, FileJson, Play, RefreshCw, Terminal, ArrowUpDown, Sigma, Maximize2, Minimize2, XCircle, Network, ChevronLeft, ChevronRight, Cpu, Sparkles, Clock, HelpCircle, Settings2, Flame, Info } from 'lucide-react';
import { initDuckDB, registerTable, runQuery } from '../services/duckDbService';
import { compileGraphToSql } from '../services/graphService';
import { 
  SqlEngine, 
  checkSparkAvailability, 
  recommendEngine, 
  executeSparkQuery,
  translateToSparkSql,
  validateSql,
  getDialectHints,
  estimateComplexity,
  SparkQueryResult 
} from '../services/sparkSqlService';

interface SqlPreviewProps {
  sourceTables: TableDef[];
  targetTable: TableDef;
  mappings: Mapping[];
  columnNotes: Record<string, string>;
}

const ALGO_ICONS: Record<MappingAlgorithm, React.ElementType> = {
    USER: Check,
    VALENTINA: Zap,
    COMA: GitMerge,
    DUMAS: Database,
    EMBDI: Search,
    GEMINI: BrainCircuit,
    VOTING: Vote
};

const ALGO_COLORS: Record<MappingAlgorithm, string> = {
    USER: 'text-emerald-400',
    VALENTINA: 'text-cyan-400',
    COMA: 'text-blue-400',
    DUMAS: 'text-pink-400',
    EMBDI: 'text-violet-400',
    GEMINI: 'text-purple-400',
    VOTING: 'text-amber-400'
};

export const SqlPreview: React.FC<SqlPreviewProps> = ({ sourceTables, targetTable, mappings, columnNotes }) => {
  const [activeTab, setActiveTab] = useState<'EDITOR' | 'REPORT'>('EDITOR');
  const [selectedSourceId, setSelectedSourceId] = useState<string>('ALL');
  const [engineMode, setEngineMode] = useState<'BASIC' | 'GRAPH'>('BASIC');
  
  // SQL Engine State
  const [sqlEngine, setSqlEngine] = useState<SqlEngine>('DUCKDB');
  const [sparkAvailable, setSparkAvailable] = useState<boolean>(false);
  const [engineRecommendation, setEngineRecommendation] = useState<string>('');
  const [showDialectHints, setShowDialectHints] = useState(false);
  
  // Editor State
  const [sqlEditorContent, setSqlEditorContent] = useState('');
  const [editorHeight, setEditorHeight] = useState(50); // Percentage
  const [isMaximized, setIsMaximized] = useState(false);
  
  // Live Preview State
  const [queryResult, setQueryResult] = useState<any[]>([]);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [dbInitialized, setDbInitialized] = useState(false);
  
  // Execution Stats
  const [lastExecutionTime, setLastExecutionTime] = useState<number | null>(null);
  const [lastEngine, setLastEngine] = useState<SqlEngine | null>(null);
  const [queryComplexity, setQueryComplexity] = useState<'low' | 'medium' | 'high'>('low');

  // Data Explorer State
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [showStats, setShowStats] = useState(false);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const ROWS_PER_PAGE = 100;

  // Check Spark availability on mount
  useEffect(() => {
    checkSparkAvailability().then(available => {
      setSparkAvailable(available);
      if (available) {
        console.log('Spark SQL cluster is available');
      }
    });
  }, []);

  // Get engine recommendation when tables change
  useEffect(() => {
    if (sourceTables.length > 0) {
      recommendEngine(sourceTables).then(rec => {
        setEngineRecommendation(rec.reason);
        // Auto-select if in AUTO mode
        if (sqlEngine === 'AUTO') {
          setSqlEngine(rec.recommended);
        }
      });
    }
  }, [sourceTables, sqlEngine]);

  // Update query complexity estimate
  useEffect(() => {
    setQueryComplexity(estimateComplexity(sqlEditorContent));
  }, [sqlEditorContent]);

  // Filter source tables based on dropdown
  const visibleSourceTables = useMemo(() => {
      if (selectedSourceId === 'ALL') return sourceTables;
      return sourceTables.filter(t => t.id === selectedSourceId);
  }, [sourceTables, selectedSourceId]);

  // Generate SQL that is safe for execution (no placeholders)
  const generateExecutableSql = (forDisplay: boolean = false) => {
    // --- ENTERPRISE MODE: USE GRAPH COMPILER ---
    if (engineMode === 'GRAPH') {
        return compileGraphToSql(visibleSourceTables, targetTable, mappings);
    }

    // --- BASIC MODE: STANDARD UNIONS ---
    if (!targetTable) return '-- No target table defined';

    const unions = visibleSourceTables.map((sourceTable) => {
       const lines = targetTable.columns.map(targetCol => {
           const mapping = mappings.find(m => {
               if (m.targetColumnId !== targetCol.id || !m.isConfirmed) return false;
               const srcCol = sourceTable.columns.find(c => c.id === m.sourceColumnId);
               return !!srcCol;
           });
           
           let sourceExpr = 'NULL';
           let commentParts: string[] = [];

           if (mapping) {
              const realSrcCol = sourceTable.columns.find(c => c.id === mapping.sourceColumnId);
              if (realSrcCol) {
                  // Handle transformations specifically for execution
                  if (mapping.transformation.type === 'unit_conversion') {
                      const factor = mapping.transformation.expression && !isNaN(Number(mapping.transformation.expression)) 
                        ? mapping.transformation.expression 
                        : '1.0'; // Default to 1.0 if no factor parsed yet
                      
                      if (forDisplay) {
                          sourceExpr = `(${realSrcCol.name} * [CONVERSION_FACTOR])`;
                      } else {
                          // DuckDB cast to ensure math works
                          sourceExpr = `(CAST("${realSrcCol.name}" AS DOUBLE) * ${factor})`; 
                      }
                      commentParts.push(`Converted: ${mapping.transformation.description}`);
                  } else {
                      // Quote column names for SQL safety
                      sourceExpr = `"${realSrcCol.name}"`;
                  }
                  
                  if (forDisplay && columnNotes[realSrcCol.id]) {
                      commentParts.push(`Note: ${columnNotes[realSrcCol.id]}`);
                  }
              }
           }

           const commentStr = (forDisplay && commentParts.length > 0) ? ` -- ${commentParts.join(' | ')}` : '';

           return `    ${sourceExpr} as "${targetCol.name}"${forDisplay ? ',' : ''}${commentStr}`;
       });

       // Join logic differs for display vs execution (commas)
       const columnsBlock = forDisplay 
         ? lines.join('\n').replace(/,$/, '') 
         : lines.join(',\n');

       return `SELECT\n${columnsBlock}\nFROM "${sourceTable.name}"`;
    });

    const unionKey = '\n\nUNION ALL\n\n';
    const body = unions.join(unionKey);
    
    return body;
  };

  // Update editor content when selection changes
  useEffect(() => {
      const generated = generateExecutableSql(false);
      setSqlEditorContent(generated);
  }, [selectedSourceId, mappings, targetTable, sourceTables, engineMode]);

  const handleRunQuery = async () => {
      // Validate SQL first
      const validation = validateSql(sqlEditorContent);
      if (!validation.valid) {
          setExecutionError(validation.errors.join(', '));
          return;
      }

      setIsExecuting(true);
      setExecutionError(null);
      setSortConfig(null);
      setFilters({});
      setCurrentPage(1);
      
      const startTime = performance.now();

      try {
          // Determine which engine to use
          let engineToUse = sqlEngine;
          if (sqlEngine === 'AUTO') {
              const rec = await recommendEngine(visibleSourceTables);
              engineToUse = rec.recommended;
          }

          if (engineToUse === 'SPARK' && sparkAvailable) {
              // Use Spark SQL via backend
              const result = await executeSparkQuery(
                  sqlEditorContent,
                  visibleSourceTables,
                  { limit: 10000, timeout: 60000 }
              );
              setQueryResult(result.data);
              setLastExecutionTime(result.executionTimeMs);
              setLastEngine('SPARK');
          } else {
              // Use DuckDB (in-browser)
              if (!dbInitialized) {
                  await initDuckDB();
                  for (const table of visibleSourceTables) {
                      await registerTable(table);
                  }
                  setDbInitialized(true);
              }
              
              const res = await runQuery(sqlEditorContent);
              setQueryResult(res);
              setLastExecutionTime(Math.round(performance.now() - startTime));
              setLastEngine('DUCKDB');
          }
      } catch (e: any) {
          console.error(e);
          setExecutionError(e.message);
      } finally {
          setIsExecuting(false);
      }
  };

  // --- Data Explorer Logic ---

  const handleSort = (key: string) => {
      let direction: 'asc' | 'desc' = 'asc';
      if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
          direction = 'desc';
      }
      setSortConfig({ key, direction });
  };

  const filteredSortedData = useMemo(() => {
      let data = [...queryResult];

      // 1. Filter
      const activeFilters = (Object.entries(filters) as [string, string][]).filter(([_, val]) => val.trim() !== '');
      if (activeFilters.length > 0) {
          data = data.filter(row => {
              return activeFilters.every(([key, filterVal]) => {
                  const cellVal = String(row[key] ?? '').toLowerCase();
                  return cellVal.includes(filterVal.toLowerCase());
              });
          });
      }

      // 2. Sort
      if (sortConfig) {
          data.sort((a, b) => {
              const valA = a[sortConfig.key];
              const valB = b[sortConfig.key];
              
              if (valA === null) return 1;
              if (valB === null) return -1;

              if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
              if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
              return 0;
          });
      }

      return data;
  }, [queryResult, sortConfig, filters]);

  // Pagination Logic
  const totalPages = Math.ceil(filteredSortedData.length / ROWS_PER_PAGE);
  const visibleData = useMemo(() => {
      const start = (currentPage - 1) * ROWS_PER_PAGE;
      return filteredSortedData.slice(start, start + ROWS_PER_PAGE);
  }, [filteredSortedData, currentPage]);

  const columnStats = useMemo(() => {
      if (!showStats || filteredSortedData.length === 0) return {};
      
      // Stats should run on the FULL filtered dataset, not just the visible page
      const keys = Object.keys(filteredSortedData[0]);
      const stats: Record<string, { min: any, max: any, mean: number | null, nulls: number, unique: number }> = {};

      keys.forEach(key => {
          const values = filteredSortedData.map(row => row[key]);
          const nonNulls = values.filter(v => v !== null && v !== undefined);
          const distinct = new Set(nonNulls);
          
          // Check if numeric
          const isNumeric = nonNulls.length > 0 && nonNulls.every(v => !isNaN(Number(v)));
          
          let min = null, max = null, mean = null;

          if (isNumeric && nonNulls.length > 0) {
              const nums = nonNulls.map(Number);
              min = Math.min(...nums);
              max = Math.max(...nums);
              const sum = nums.reduce((a, b) => a + b, 0);
              mean = sum / nums.length;
          }

          stats[key] = {
              min: isNumeric ? min?.toFixed(2) : '-',
              max: isNumeric ? max?.toFixed(2) : '-',
              mean: mean,
              nulls: values.length - nonNulls.length,
              unique: distinct.size
          };
      });

      return stats;
  }, [filteredSortedData, showStats]);

  // --- Resizing Logic ---
  const dragRef = useRef<HTMLDivElement>(null);
  
  const handleMouseDown = (e: React.MouseEvent) => {
      e.preventDefault();
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
  };

  const handleMouseMove = (e: MouseEvent) => {
      const newHeight = (e.clientY / window.innerHeight) * 100;
      if (newHeight > 10 && newHeight < 90) {
          setEditorHeight(newHeight);
      }
  };

  const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
  };

  const downloadMappingJson = () => {
      // ... (Keep existing download logic)
      const mappedFields = mappings.filter(m => m.isConfirmed).map(m => {
             const srcCol = sourceTables.flatMap(t => t.columns).find(c => c.id === m.sourceColumnId);
             const tgtCol = targetTable.columns.find(c => c.id === m.targetColumnId);
             const notes = [
                 columnNotes[m.targetColumnId] ? `Target Note: ${columnNotes[m.targetColumnId]}` : null,
                 columnNotes[m.sourceColumnId] ? `Source Note: ${columnNotes[m.sourceColumnId]}` : null
             ].filter(Boolean).join(' | ');

             return {
                 Target_Field: tgtCol?.name || 'Unknown',
                 Target_Type: tgtCol?.type || 'Unknown',
                 Source_Table: srcCol?.tableName || 'Unknown',
                 Source_Field: srcCol?.name || 'Unknown',
                 Source_Type: srcCol?.type || 'Unknown',
                 Mapping_Method: m.algorithm,
                 Confidence_Score: `${Math.round(m.confidence * 100)}%`,
                 Transformation: m.transformation.type === 'unit_conversion' ? 'Conversion Required' : 'Direct',
                 Review_Notes: notes || 'N/A'
             };
        });

      const mappedTargetIds = new Set(mappings.filter(m => m.isConfirmed).map(m => m.targetColumnId));
      const unmappedFields = targetTable.columns
          .filter(c => !mappedTargetIds.has(c.id))
          .map(c => ({
              Target_Field: c.name,
              Target_Type: c.type,
              Status: "MISSING_FROM_SOURCE",
              Notes: columnNotes[c.id] || 'No Match Found'
          }));

      const report = {
          Report_Generated: new Date().toISOString(),
          Project_Name: "Data Atelier Schema Map",
          Summary: {
              Total_Target_Fields: targetTable.columns.length,
              Mapped_Fields: mappedFields.length,
              Unmapped_Fields: unmappedFields.length
          },
          Mapped_Fields_Detail: mappedFields,
          Unmapped_Fields_Detail: unmappedFields
      };

      const blob = new Blob([JSON.stringify(report, null, 4)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Atelier_Mapping_Docs_${new Date().toISOString().slice(0,10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col bg-slate-900">
       {/* Header */}
       <div className="flex items-center justify-between px-6 pt-4 border-b border-slate-800 bg-slate-950">
           <div className="flex items-center gap-1">
               <button onClick={() => setActiveTab('EDITOR')} className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-t-lg transition-all ${activeTab === 'EDITOR' ? 'bg-slate-900 text-blue-400 border-t border-x border-slate-800' : 'text-slate-500 hover:text-slate-300'}`}>
                   <Terminal size={16} /> Query Editor
               </button>
               <button onClick={() => setActiveTab('REPORT')} className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-t-lg transition-all ${activeTab === 'REPORT' ? 'bg-slate-900 text-white border-t border-x border-slate-800' : 'text-slate-500 hover:text-slate-300'}`}>
                   <FileText size={16} /> Match Analysis Report
               </button>
           </div>
           
           <div className="flex items-center gap-3 pb-2">
               {/* SQL Engine Selector */}
               <div className="bg-slate-900 p-0.5 rounded-lg border border-slate-700 flex items-center shadow-inner">
                   <button 
                    onClick={() => { setSqlEngine('DUCKDB'); setDbInitialized(false); }}
                    title="DuckDB: Fast in-browser SQL for datasets < 500K rows"
                    className={`px-3 py-1 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all ${sqlEngine === 'DUCKDB' ? 'bg-amber-600 text-white shadow' : 'text-slate-500 hover:text-slate-300'}`}
                   >
                       <Database size={12} /> DuckDB
                   </button>
                   <button 
                    onClick={() => { setSqlEngine('SPARK'); setDbInitialized(false); }}
                    disabled={!sparkAvailable}
                    title={sparkAvailable ? "Spark SQL: Distributed processing for large datasets" : "Spark cluster not available"}
                    className={`px-3 py-1 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all ${sqlEngine === 'SPARK' ? 'bg-orange-600 text-white shadow' : sparkAvailable ? 'text-slate-500 hover:text-slate-300' : 'text-slate-700 cursor-not-allowed'}`}
                   >
                       <Flame size={12} /> Spark SQL
                   </button>
                   <button 
                    onClick={() => { setSqlEngine('AUTO'); setDbInitialized(false); }}
                    title="Auto-select best engine based on data size"
                    className={`px-3 py-1 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all ${sqlEngine === 'AUTO' ? 'bg-emerald-600 text-white shadow' : 'text-slate-500 hover:text-slate-300'}`}
                   >
                       <Sparkles size={12} /> Auto
                   </button>
               </div>

               <div className="h-6 w-px bg-slate-800"></div>

               {/* Compilation Engine Switcher */}
               <div className="bg-slate-900 p-0.5 rounded-lg border border-slate-700 flex items-center shadow-inner">
                   <button 
                    onClick={() => setEngineMode('BASIC')}
                    className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${engineMode === 'BASIC' ? 'bg-slate-700 text-white shadow' : 'text-slate-500 hover:text-slate-300'}`}
                   >
                       Basic Union
                   </button>
                   <button 
                    onClick={() => setEngineMode('GRAPH')}
                    className={`px-3 py-1 text-xs font-bold rounded-md flex items-center gap-1.5 transition-all ${engineMode === 'GRAPH' ? 'bg-indigo-600 text-white shadow' : 'text-slate-500 hover:text-slate-300'}`}
                   >
                       <Network size={12} /> Knowledge Graph
                   </button>
               </div>

               <div className="h-6 w-px bg-slate-800"></div>

               {/* Dialect Hints Toggle */}
               <button 
                onClick={() => setShowDialectHints(!showDialectHints)}
                title="Show SQL dialect hints"
                className={`p-1.5 rounded transition-colors ${showDialectHints ? 'bg-blue-900/30 text-blue-400' : 'text-slate-500 hover:text-slate-300'}`}
               >
                   <HelpCircle size={14} />
               </button>

               <button onClick={downloadMappingJson} className="flex items-center gap-1.5 bg-emerald-900/20 hover:bg-emerald-900/30 text-emerald-400 px-3 py-1.5 rounded-md text-xs font-medium border border-emerald-900/50">
                   <FileJson size={14} /> Download Docs (JSON)
               </button>
               
               <div className="h-6 w-px bg-slate-800"></div>
               
               <div className="flex items-center gap-2 text-sm text-slate-400">
                   <Filter size={14} /> <span>Source View:</span>
               </div>
               <select value={selectedSourceId} onChange={(e) => { setSelectedSourceId(e.target.value); setDbInitialized(false); }} className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-md px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-600">
                   <option value="ALL">Unified View (All Tables)</option>
                   {sourceTables.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
               </select>
           </div>
       </div>

       <div className="flex-1 bg-slate-950 overflow-hidden relative">
           {activeTab === 'EDITOR' && (
               <div className="h-full flex flex-col relative">
                   
                   {/* Top Pane (Editor) */}
                   {!isMaximized && (
                       <div style={{ height: `${editorHeight}%` }} className="bg-slate-900 flex flex-col border-b border-slate-800 min-h-[100px]">
                           <div className="flex items-center justify-between px-4 py-2 bg-slate-800 border-b border-slate-700/50">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">SQL Script</span>
                                    {engineMode === 'GRAPH' && <span className="text-[10px] bg-indigo-900/50 text-indigo-300 px-1.5 rounded flex items-center gap-1 border border-indigo-500/30"><Network size={10} /> Topology-Aware Compilation</span>}
                                    <span className={`text-[10px] px-1.5 rounded flex items-center gap-1 ${sqlEngine === 'SPARK' ? 'bg-orange-900/50 text-orange-300 border border-orange-500/30' : 'bg-amber-900/50 text-amber-300 border border-amber-500/30'}`}>
                                        {sqlEngine === 'SPARK' ? <><Flame size={10} /> Spark SQL</> : <><Database size={10} /> DuckDB</>}
                                    </span>
                                    {/* Query Complexity Indicator */}
                                    <span className={`text-[10px] px-1.5 rounded border ${
                                        queryComplexity === 'high' ? 'bg-red-900/30 text-red-400 border-red-500/30' :
                                        queryComplexity === 'medium' ? 'bg-yellow-900/30 text-yellow-400 border-yellow-500/30' :
                                        'bg-green-900/30 text-green-400 border-green-500/30'
                                    }`}>
                                        {queryComplexity} complexity
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    {/* Execution Stats */}
                                    {lastExecutionTime !== null && (
                                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 bg-slate-900 px-2 py-1 rounded border border-slate-700">
                                            <Clock size={10} />
                                            <span>{lastExecutionTime}ms</span>
                                            {lastEngine && (
                                                <>
                                                    <span className="text-slate-600">via</span>
                                                    <span className={lastEngine === 'SPARK' ? 'text-orange-400' : 'text-amber-400'}>{lastEngine}</span>
                                                </>
                                            )}
                                        </div>
                                    )}
                                    <button onClick={handleRunQuery} disabled={isExecuting} className="bg-blue-600 hover:bg-blue-500 text-white px-3 py-1 rounded text-xs font-bold flex items-center gap-1.5 shadow-lg shadow-blue-900/20 transition-all">
                                        {isExecuting ? <RefreshCw size={12} className="animate-spin" /> : <Play size={12} fill="currentColor" />} Run Query
                                    </button>
                                </div>
                           </div>
                           
                           {/* Dialect Hints Panel */}
                           {showDialectHints && (
                               <div className="px-4 py-2 bg-blue-900/20 border-b border-blue-500/20">
                                   <div className="flex items-start gap-2 text-[11px] text-blue-300">
                                       <Info size={12} className="mt-0.5 flex-shrink-0" />
                                       <div className="flex flex-wrap gap-3">
                                           {getDialectHints(sqlEngine === 'AUTO' ? 'DUCKDB' : sqlEngine).map((hint, i) => (
                                               <span key={i} className="bg-blue-900/30 px-2 py-0.5 rounded">{hint}</span>
                                           ))}
                                       </div>
                                   </div>
                                   {engineRecommendation && (
                                       <div className="mt-2 text-[10px] text-slate-400 flex items-center gap-1">
                                           <Sparkles size={10} /> <span>{engineRecommendation}</span>
                                       </div>
                                   )}
                               </div>
                           )}
                           <div className="flex-1 relative group">
                               <textarea
                                    value={sqlEditorContent}
                                    onChange={(e) => setSqlEditorContent(e.target.value)}
                                    className="absolute inset-0 w-full h-full bg-[#0f172a] text-blue-100 font-mono text-sm p-4 resize-none focus:outline-none"
                                    spellCheck={false}
                               />
                           </div>
                       </div>
                   )}

                   {/* Resizer Handle */}
                   {!isMaximized && (
                       <div 
                            className="h-2 bg-slate-800 hover:bg-blue-500 cursor-ns-resize flex items-center justify-center z-20 transition-colors"
                            onMouseDown={handleMouseDown}
                       >
                           <div className="w-8 h-1 bg-slate-600 rounded-full"></div>
                       </div>
                   )}

                   {/* Bottom Pane (Results) */}
                   <div className="flex-1 bg-slate-900 flex flex-col min-h-0">
                       <div className="px-4 py-2 bg-slate-800 border-b border-slate-700/50 flex justify-between items-center">
                            <div className="flex items-center gap-4">
                                <span className="text-xs font-bold text-emerald-500 uppercase tracking-wider flex items-center gap-2">
                                    <Database size={12} /> Query Results
                                </span>
                                {lastEngine && lastExecutionTime !== null && (
                                    <div className="flex items-center gap-2 text-[10px]">
                                        <span className={`px-1.5 py-0.5 rounded ${lastEngine === 'SPARK' ? 'bg-orange-900/30 text-orange-400' : 'bg-amber-900/30 text-amber-400'}`}>
                                            {lastEngine === 'SPARK' ? <><Flame size={10} className="inline mr-1" />Spark</> : <><Database size={10} className="inline mr-1" />DuckDB</>}
                                        </span>
                                        <span className="text-slate-500">•</span>
                                        <span className="text-slate-400"><Clock size={10} className="inline mr-1" />{lastExecutionTime}ms</span>
                                    </div>
                                )}
                                {queryResult.length > 0 && (
                                    <button 
                                        onClick={() => setShowStats(!showStats)}
                                        className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] border transition-colors ${showStats ? 'bg-purple-900/30 text-purple-400 border-purple-500/50' : 'bg-slate-700 text-slate-400 border-slate-600 hover:text-slate-200'}`}
                                    >
                                        <Sigma size={10} /> Stats
                                    </button>
                                )}
                            </div>
                            <div className="flex items-center gap-3">
                                {queryResult.length > 0 && (
                                    <div className="flex items-center gap-2 text-[10px] text-slate-400 bg-slate-950 px-2 py-1 rounded border border-slate-700">
                                        <span>Page {currentPage} of {totalPages}</span>
                                        <span className="text-slate-600">|</span>
                                        <span>{filteredSortedData.length} Total Rows</span>
                                    </div>
                                )}
                                <button onClick={() => setIsMaximized(!isMaximized)} className="text-slate-400 hover:text-white">
                                    {isMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                                </button>
                            </div>
                       </div>
                       
                       <div className="flex-1 overflow-auto bg-slate-950 relative flex flex-col">
                           <div className="flex-1 overflow-auto">
                               {executionError ? (
                                   <div className="absolute inset-0 flex flex-col items-center justify-center text-red-400 gap-3 p-4">
                                       <AlertCircle size={32} />
                                       <div className="text-center">
                                           <h3 className="font-bold">Execution Error</h3>
                                           <p className="text-xs font-mono mt-2 bg-slate-900 p-2 rounded border border-red-900/30">{executionError}</p>
                                       </div>
                                   </div>
                               ) : queryResult.length === 0 ? (
                                   <div className="absolute inset-0 flex items-center justify-center text-slate-600 italic text-sm">
                                       {isExecuting ? 'Processing...' : 'Run the query to see results.'}
                                   </div>
                               ) : (
                                   <table className="w-full text-left border-collapse">
                                       <thead className="sticky top-0 bg-slate-800 text-xs font-bold text-slate-300 shadow-sm z-10">
                                           <tr>
                                               {Object.keys(queryResult[0]).map(key => (
                                                   <th key={key} className="border-b border-slate-700 whitespace-nowrap bg-slate-800 min-w-[150px] p-0 align-top group">
                                                       <div className="flex flex-col">
                                                           {/* Header Top: Label + Sort */}
                                                           <div 
                                                                className="flex items-center justify-between px-4 py-2 cursor-pointer hover:bg-slate-700 transition-colors"
                                                                onClick={() => handleSort(key)}
                                                           >
                                                               <span className="truncate">{key}</span>
                                                               <div className={`flex items-center ${sortConfig?.key === key ? 'text-blue-400' : 'text-slate-600 group-hover:text-slate-400'}`}>
                                                                   <ArrowUpDown size={10} />
                                                               </div>
                                                           </div>
                                                           
                                                           {/* Stats Row */}
                                                           {showStats && columnStats[key] && (
                                                               <div className="px-4 py-1.5 bg-slate-900/50 border-t border-slate-800/50 text-[9px] text-slate-400 font-mono space-y-0.5">
                                                                   <div className="flex justify-between"><span>Uniq:</span> <span className="text-purple-300">{columnStats[key].unique}</span></div>
                                                                   <div className="flex justify-between"><span>Null:</span> <span className={columnStats[key].nulls > 0 ? "text-red-400" : "text-slate-500"}>{columnStats[key].nulls}</span></div>
                                                                   {columnStats[key].mean !== null && (
                                                                       <>
                                                                        <div className="flex justify-between"><span>Mean:</span> <span className="text-cyan-300">{columnStats[key].mean?.toFixed(2)}</span></div>
                                                                        <div className="flex justify-between text-slate-600"><span>Min:</span> <span>{columnStats[key].min}</span></div>
                                                                       </>
                                                                   )}
                                                               </div>
                                                           )}

                                                           {/* Filter Input */}
                                                           <div className="px-2 pb-2 bg-slate-800">
                                                               <div className="relative">
                                                                   <input 
                                                                        type="text" 
                                                                        placeholder="Filter..."
                                                                        value={filters[key] || ''}
                                                                        onChange={(e) => { setFilters(p => ({...p, [key]: e.target.value})); setCurrentPage(1); }}
                                                                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[10px] text-slate-200 focus:border-blue-500 focus:outline-none"
                                                                   />
                                                                   {filters[key] && (
                                                                       <button onClick={() => { setFilters(p => ({...p, [key]: ''})); setCurrentPage(1); }} className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white">
                                                                           <XCircle size={10} />
                                                                       </button>
                                                                   )}
                                                               </div>
                                                           </div>
                                                       </div>
                                                   </th>
                                               ))}
                                           </tr>
                                       </thead>
                                       <tbody className="text-sm text-slate-300 divide-y divide-slate-800/50">
                                           {visibleData.map((row, i) => (
                                               <tr key={i} className="hover:bg-slate-800/50 transition-colors">
                                                   {Object.keys(queryResult[0]).map((key, j) => (
                                                       <td key={j} className="px-4 py-2 whitespace-nowrap truncate max-w-xs border-r border-slate-800/30">
                                                           {row[key] === null ? <span className="text-slate-600 italic">NULL</span> : String(row[key])}
                                                       </td>
                                                   ))}
                                               </tr>
                                           ))}
                                       </tbody>
                                   </table>
                               )}
                           </div>

                           {/* Pagination Footer */}
                           {queryResult.length > 0 && (
                               <div className="border-t border-slate-800 bg-slate-900 p-2 flex items-center justify-center gap-4 text-xs">
                                   <button 
                                    disabled={currentPage === 1}
                                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                    className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                                   >
                                       <ChevronLeft size={16} />
                                   </button>
                                   <span className="text-slate-400 font-mono">Page <span className="text-white font-bold">{currentPage}</span> of {totalPages}</span>
                                   <button 
                                    disabled={currentPage === totalPages}
                                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                    className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                                   >
                                       <ChevronRight size={16} />
                                   </button>
                               </div>
                           )}
                       </div>
                   </div>
               </div>
           )}

           {activeTab === 'REPORT' && (
               <div className="h-full flex flex-col">
                   <div className="bg-slate-900 rounded-lg border border-slate-800 overflow-hidden flex-1 flex flex-col shadow-xl m-4">
                       <div className="grid grid-cols-12 gap-4 px-6 py-3 bg-slate-800/50 border-b border-slate-700 text-xs font-bold text-slate-400 uppercase tracking-wider">
                           <div className="col-span-3">Target Column</div>
                           <div className="col-span-3">Matched Source</div>
                           <div className="col-span-2">Algorithm</div>
                           <div className="col-span-1 text-right">Confidence</div>
                           <div className="col-span-3">Reasoning / Voting Logic</div>
                       </div>
                       <div className="overflow-y-auto flex-1">
                           {targetTable.columns.map((targetCol, idx) => {
                               const matches = mappings.filter(m => m.targetColumnId === targetCol.id && m.isConfirmed);
                               const visibleMatches = selectedSourceId === 'ALL' ? matches : matches.filter(m => {
                                    const srcCol = sourceTables.flatMap(t => t.columns).find(c => c.id === m.sourceColumnId);
                                    return srcCol?.tableName === visibleSourceTables[0]?.name;
                                });
                               const hasMatches = visibleMatches.length > 0;

                               return (
                                   <div key={targetCol.id} className={`grid grid-cols-12 gap-4 px-6 py-4 border-b border-slate-800/50 items-center hover:bg-slate-800/30 transition-colors ${idx % 2 === 0 ? 'bg-slate-900' : 'bg-slate-900/50'}`}>
                                       <div className="col-span-3 font-medium text-slate-200 flex items-center gap-2">
                                            <span className="text-emerald-500/50">#</span> {targetCol.name}
                                            <span className="text-[10px] text-slate-600 px-1.5 border border-slate-700 rounded">{targetCol.type}</span>
                                       </div>
                                       <div className="col-span-9">
                                            {hasMatches ? (
                                                <div className="flex flex-col gap-2">
                                                    {visibleMatches.map(match => {
                                                        const sourceCol = sourceTables.flatMap(t => t.columns).find(c => c.id === match.sourceColumnId);
                                                        const Icon = ALGO_ICONS[match.algorithm];
                                                        return (
                                                            <div key={match.id} className="grid grid-cols-9 gap-4 items-center">
                                                                <div className="col-span-3 text-sm text-slate-300">
                                                                     <div className="flex flex-col">
                                                                         <span className="text-white font-medium">{sourceCol?.name}</span>
                                                                         <span className="text-[10px] text-slate-500">{sourceCol?.tableName}</span>
                                                                     </div>
                                                                </div>
                                                                <div className="col-span-2 flex items-center gap-2">
                                                                    <Icon size={14} className={ALGO_COLORS[match.algorithm]} />
                                                                    <span className={`text-xs font-bold ${ALGO_COLORS[match.algorithm]}`}>{match.algorithm === 'USER' ? 'MANUAL' : match.algorithm}</span>
                                                                </div>
                                                                <div className="col-span-1 text-right">
                                                                    <span className={`text-xs font-bold px-2 py-1 rounded-full ${match.confidence > 0.8 ? 'bg-emerald-900/30 text-emerald-400' : 'bg-amber-900/30 text-amber-400'}`}>{Math.round(match.confidence * 100)}%</span>
                                                                </div>
                                                                <div className="col-span-3 text-xs text-slate-400">
                                                                    {match.reasons?.map((reason, i) => (
                                                                        <div key={i} className="truncate flex items-center gap-1"><span className="w-1 h-1 rounded-full bg-slate-600"></span>{reason}</div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-9 gap-4">
                                                    <div className="col-span-3 text-slate-600 italic flex items-center gap-1"><AlertCircle size={12} /> {selectedSourceId !== 'ALL' ? 'Not mapped in this file' : 'Unmapped'}</div>
                                                    <div className="col-span-6 text-slate-800">-</div>
                                                </div>
                                            )}
                                       </div>
                                   </div>
                               );
                           })}
                       </div>
                   </div>
               </div>
           )}
       </div>
    </div>
  );
};
