
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { TableDef, ColumnDef, Mapping, MappingAlgorithm } from '../types';
import { GripVertical, Trash2, Check, BrainCircuit, Zap, Info, Eye, X, Key, AlertCircle, GitMerge, Database, Search, Settings2, Microscope, StickyNote, Building2 } from 'lucide-react';

interface MappingCanvasProps {
  sourceTables: TableDef[];
  targetTable: TableDef | null;
  mappings: Mapping[];
  setMappings: React.Dispatch<React.SetStateAction<Mapping[]>>;
  onRunStrategies: (strategies: Record<string, boolean>) => void;
  processingStatus: string; 
  onDeepScan: (tableId: string) => void;
  columnNotes: Record<string, string>;
  setColumnNotes: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onInspect: (tableId: string) => void;
  onTogglePrimaryKey: (tableId: string, colName: string) => void;
}

// Configuration for Algorithm visuals
const ALGO_STYLES: Record<MappingAlgorithm, { color: string, label: string, icon: React.ElementType, strokeClass: string, description: string }> = {
    USER: { 
        color: '#10b981', 
        label: 'Confirmed', 
        icon: Check, 
        strokeClass: 'stroke-emerald-500',
        description: 'Manually confirmed mappings by the user.'
    },
    ENTERPRISE: {
        color: '#14b8a6', 
        label: 'Enterprise', 
        icon: Building2, 
        strokeClass: 'stroke-teal-500',
        description: 'Enterprise-grade hybrid mapper. Combines schema knowledge + generated metadata + 15 matching algorithms with weighted voting. Best for accuracy.'
    },
    VALENTINA: { 
        color: '#06b6d4', 
        label: 'Valentina', 
        icon: Zap, 
        strokeClass: 'stroke-cyan-500',
        description: 'Fast, heuristic matcher using Jaccard (overlap) and Levenshtein (spelling) distance. Best for typo tolerance.'
    },
    COMA: { 
        color: '#3b82f6', 
        label: 'COMA (Hybrid)', 
        icon: GitMerge, 
        strokeClass: 'stroke-blue-500',
        description: 'Hybrid matcher combining Trigram string similarity with Data Type compatibility checks.'
    },
    DUMAS: { 
        color: '#ec4899', 
        label: 'Dumas (Content)', 
        icon: Database, 
        strokeClass: 'stroke-pink-500',
        description: 'Instance-based matcher. Ignores column names and compares actual data content/overlap. Good for cryptic headers.'
    },
    EMBDI: { 
        color: '#8b5cf6', 
        label: 'EmbDI (Vector)', 
        icon: Search, 
        strokeClass: 'stroke-violet-500',
        description: 'Semantic matcher using high-dimensional vector embeddings to find conceptual similarities (e.g., Field ~= Area).'
    },
    GEMINI: { 
        color: '#a855f7', 
        label: 'Gemini (LLM)', 
        icon: BrainCircuit, 
        strokeClass: 'stroke-purple-500',
        description: 'Google\'s GenAI. Understands context, abbreviations, and complex semantic relationships.'
    },
    PIPELINE: {
        color: '#6b7280',
        label: 'Pipeline',
        icon: GitMerge,
        strokeClass: 'stroke-gray-500',
        description: 'System-generated mapping from pipeline execution.'
    }
};

export const MappingCanvas: React.FC<MappingCanvasProps> = ({
  sourceTables,
  targetTable,
  mappings,
  setMappings,
  onRunStrategies,
  processingStatus,
  onDeepScan,
  columnNotes,
  setColumnNotes,
  onInspect,
  onTogglePrimaryKey
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [nodePositions, setNodePositions] = useState<Record<string, { x: number, y: number }>>({});
  const [hoveredCol, setHoveredCol] = useState<{ col: ColumnDef, x: number, y: number } | null>(null);
  const [showStrategyMenu, setShowStrategyMenu] = useState(false);
  const [hoveredStrategy, setHoveredStrategy] = useState<MappingAlgorithm | null>(null);
  const [scanningTable, setScanningTable] = useState<string | null>(null);
  
  // Sticky Note State (Floating)
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [activeNotePos, setActiveNotePos] = useState<{ x: number, y: number, align: 'LEFT' | 'RIGHT' } | null>(null);

  // Strategies
  const [strategies, setStrategies] = useState({
      useEnterprise: true,  // NEW: Enterprise Mapper (recommended)
      useValentina: true,
      useComa: true,
      useDumas: true,
      useEmbDI: false, // Default off as it uses more API
      useGemini: true
  });

  // Visibility Filter
  const [visibleAlgos, setVisibleAlgos] = useState<Record<MappingAlgorithm, boolean>>({
      USER: true,
      ENTERPRISE: true,
      VALENTINA: true,
      COMA: true,
      DUMAS: true,
      EMBDI: true,
      GEMINI: true,
      PIPELINE: true
  });

  // --- Position Calculation ---
  const updatePositions = useCallback(() => {
    if (!containerRef.current) return;
    const containerRect = containerRef.current.getBoundingClientRect();
    const newPositions: Record<string, { x: number, y: number }> = {};

    const dots = document.querySelectorAll('[data-col-id]');
    dots.forEach((dot) => {
      const rect = dot.getBoundingClientRect();
      const id = dot.getAttribute('data-col-id');
      if (id) {
        newPositions[id] = {
          x: rect.left - containerRect.left + (rect.width / 2),
          y: rect.top - containerRect.top + (rect.height / 2)
        };
      }
    });
    setNodePositions(newPositions);
  }, [sourceTables, targetTable, mappings]);

  useEffect(() => {
    updatePositions();
    window.addEventListener('resize', updatePositions);
    const panels = document.querySelectorAll('.scroll-panel');
    panels.forEach(p => p.addEventListener('scroll', updatePositions));
    return () => {
        window.removeEventListener('resize', updatePositions);
        panels.forEach(p => p.removeEventListener('scroll', updatePositions));
    };
  }, [updatePositions]);

  const getSourceColInfo = (colId: string) => {
      return sourceTables.flatMap(t => t.columns).find(c => c.id === colId);
  };

  const getSourceTableId = (colId: string) => {
      const table = sourceTables.find(t => t.columns.some(c => c.id === colId));
      return table?.id;
  };

  const handleDeepScanClick = async (tableId: string) => {
      setScanningTable(tableId);
      await onDeepScan(tableId);
      setScanningTable(null);
  };

  // --- Logic ---

  const handleDotClick = (id: string, side: 'SOURCE' | 'TARGET') => {
    if (side === 'SOURCE') {
      setActiveSource(prev => prev === id ? null : id);
    } else {
      if (activeSource) {
        const sourceCol = getSourceColInfo(activeSource);
        const sourceTableId = getSourceTableId(activeSource);
        if (!sourceCol || !sourceTableId) return;

        const newMapping: Mapping = {
          id: `user_${activeSource}_${id}_${Date.now()}`,
          sourceColumnId: activeSource,
          targetColumnId: id,
          transformation: { type: 'direct', description: 'Direct Map' },
          isConfirmed: true,
          algorithm: 'USER',
          confidence: 1
        };
        
        setMappings(prev => {
            // Filter out any existing mapping for THIS target from THIS source table
            const filtered = prev.filter(m => {
                // Keep mappings for other target columns
                if (m.targetColumnId !== id) return true;
                
                // Check if mapping belongs to same source table
                const mTableId = getSourceTableId(m.sourceColumnId);
                
                // If same table, remove it (replace). If different table, keep it (allow multi-source).
                return mTableId !== sourceTableId;
            });
            return [...filtered, newMapping];
        });
        setActiveSource(null);
      }
    }
  };

  const confirmMapping = (mapping: Mapping) => {
      const sourceCol = getSourceColInfo(mapping.sourceColumnId);
      const sourceTableId = getSourceTableId(mapping.sourceColumnId);
      if (!sourceCol || !sourceTableId) return;

      setMappings(prev => {
          const others = prev.filter(m => {
              if (m.targetColumnId !== mapping.targetColumnId) return true;
              const mTableId = getSourceTableId(m.sourceColumnId);
              return mTableId !== sourceTableId;
          });
          const confirmed: Mapping = { ...mapping, isConfirmed: true };
          return [...others, confirmed];
      });
  };

  const removeMapping = (id: string) => {
    setMappings(prev => prev.filter(m => m.id !== id));
  };

  const handleMouseEnter = (e: React.MouseEvent, col: ColumnDef) => {
      const rect = (e.target as HTMLElement).getBoundingClientRect();
      setHoveredCol({
          col,
          x: rect.right + 10,
          y: rect.top
      });
  };

  // --- Note Logic ---
  const handleNoteClick = (e: React.MouseEvent, colId: string) => {
      e.stopPropagation();
      if (activeNoteId === colId) {
          setActiveNoteId(null);
          setActiveNotePos(null);
      } else {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const screenWidth = window.innerWidth;
          
          // Decide if note should pop to Left or Right based on screen position
          const align = rect.left > screenWidth / 2 ? 'LEFT' : 'RIGHT';
          
          setActiveNoteId(colId);
          setActiveNotePos({
              x: align === 'LEFT' ? rect.left - 330 : rect.right + 10, // 320px width + padding
              y: rect.top - 20,
              align
          });
      }
  };

  const renderNoteButton = (colId: string) => {
      const hasNote = !!columnNotes[colId];
      const isActive = activeNoteId === colId;

      return (
          <button 
            onClick={(e) => handleNoteClick(e, colId)}
            className={`p-1 rounded hover:bg-slate-700 transition-colors ${hasNote || isActive ? 'text-yellow-400' : 'text-slate-600 hover:text-slate-400'}`}
            title={hasNote ? "Edit Note" : "Add Note"}
          >
              <StickyNote size={14} fill={hasNote ? "currentColor" : "none"} />
          </button>
      );
  };

  const renderConnectorLine = (mapping: Mapping) => {
    if (!visibleAlgos[mapping.algorithm] && !mapping.isConfirmed) return null;

    const start = nodePositions[mapping.sourceColumnId];
    const end = nodePositions[mapping.targetColumnId];
    if (!start || !end) return null;

    const dx = end.x - start.x;
    
    // Offsets to separate visual lines
    let offset = 0;
    if (mapping.algorithm === 'ENTERPRISE') offset = -30;
    if (mapping.algorithm === 'VALENTINA') offset = -20;
    if (mapping.algorithm === 'COMA') offset = -10;
    if (mapping.algorithm === 'DUMAS') offset = 0;
    if (mapping.algorithm === 'EMBDI') offset = 10;
    if (mapping.algorithm === 'GEMINI') offset = 20;
    if (mapping.algorithm === 'VOTING') offset = 30;
    
    const cp1 = { x: start.x + (dx * 0.5), y: start.y + offset };
    const cp2 = { x: end.x - (dx * 0.5), y: end.y + offset };
    
    const pathData = `M ${start.x} ${start.y} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${end.x} ${end.y}`;
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2 + (offset / 2);

    const style = mapping.isConfirmed ? ALGO_STYLES['USER'] : ALGO_STYLES[mapping.algorithm];

    return (
      <g key={mapping.id} className="group/line">
        <path d={pathData} stroke="transparent" strokeWidth="20" fill="none" className="cursor-pointer" />
        <path 
            d={pathData} 
            className={`${style.strokeClass} transition-all duration-500`}
            strokeWidth={mapping.isConfirmed ? "3" : "2"} 
            fill="none" 
            strokeDasharray={mapping.isConfirmed ? "0" : "6,4"}
            opacity={mapping.isConfirmed ? 1 : 0.6}
        />
        <foreignObject x={midX - 12} y={midY - 12} width="24" height="24" className="overflow-visible">
            <div className={`relative flex items-center justify-center w-6 h-6 rounded-full bg-slate-900 border shadow-lg group-hover/line:scale-125 transition-transform z-10`} style={{ borderColor: style.color }}>
                <style.icon size={12} style={{ color: style.color }} />
                <div className="absolute hidden group-hover/line:flex flex-col gap-1 bottom-full mb-2 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl p-2 w-56 z-50 pointer-events-auto">
                     <div className="text-xs font-bold text-white mb-1 border-b border-slate-800 pb-1 flex items-center gap-2">
                        <style.icon size={12} style={{ color: style.color }} />
                        {style.label}
                     </div>
                     <div className="text-[10px] text-slate-400 mb-2">
                        {mapping.isConfirmed ? (
                            <div className="text-emerald-400 font-bold mb-1">Active Mapping</div>
                        ) : (
                            <div>Confidence: {Math.round(mapping.confidence * 100)}%</div>
                        )}
                        <div className="text-slate-500">Source: {getSourceColInfo(mapping.sourceColumnId)?.tableName}</div>
                        {mapping.reasons && (
                            <div className="mt-1 text-slate-500 italic">"{mapping.reasons.join(', ')}"</div>
                        )}
                     </div>
                     {!mapping.isConfirmed && (
                        <button onClick={() => confirmMapping(mapping)} className="flex items-center gap-2 p-1.5 hover:bg-emerald-900/50 rounded text-emerald-500 text-xs font-medium text-left">
                            <Check size={12} /> Confirm Match
                        </button>
                     )}
                     <button onClick={() => removeMapping(mapping.id)} className="flex items-center gap-2 p-1.5 hover:bg-red-900/50 rounded text-red-400 text-xs font-medium text-left">
                        <Trash2 size={12} /> {mapping.isConfirmed ? 'Delete Mapping' : 'Reject Suggestion'}
                     </button>
                </div>
            </div>
        </foreignObject>
      </g>
    );
  };

  return (
    <div className="flex flex-col h-full bg-slate-950 relative" onClick={() => { setActiveNoteId(null); setActiveNotePos(null); }}>
       {hoveredCol && (
           <div className="fixed z-[100] w-64 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl pointer-events-none p-3 animate-in fade-in zoom-in-95 duration-100" style={{ left: hoveredCol.x, top: hoveredCol.y }}>
               <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2">
                   <span className="text-xs font-bold text-white truncate w-40">{hoveredCol.col.name}</span>
                   <span className="text-[9px] bg-slate-800 px-1.5 py-0.5 rounded text-slate-400">{hoveredCol.col.type}</span>
               </div>
               <div className="space-y-2">
                   <div className="text-[10px] text-slate-400 uppercase tracking-wider flex items-center gap-1">
                       <Eye size={10} /> Sample Data
                   </div>
                   <div className="bg-slate-950 rounded border border-slate-800 p-1.5 space-y-1">
                       {hoveredCol.col.sampleValues.map((val, i) => (
                           <div key={i} className="text-xs text-cyan-300 font-mono truncate">{val}</div>
                       ))}
                   </div>
               </div>
           </div>
       )}

       {/* Fixed Sticky Note Editor */}
       {activeNoteId && activeNotePos && (
           <div 
            className="fixed z-[9999] w-80 bg-yellow-50 text-slate-900 rounded-lg shadow-2xl p-0 border border-yellow-300 animate-in fade-in zoom-in-95 duration-200 flex flex-col overflow-hidden"
            style={{ top: activeNotePos.y, left: activeNotePos.x }}
            onClick={e => e.stopPropagation()}
           >
               <div className="flex justify-between items-center bg-yellow-100 border-b border-yellow-200 px-3 py-2 cursor-move">
                   <div className="flex items-center gap-2 text-yellow-800">
                       <StickyNote size={14} />
                       <span className="text-[10px] font-bold uppercase tracking-wider">Note</span>
                   </div>
                   <button onClick={() => { setActiveNoteId(null); setActiveNotePos(null); }} className="text-yellow-800 hover:text-yellow-950 hover:bg-yellow-200 rounded p-0.5 transition-colors">
                       <X size={14} />
                   </button>
               </div>
               <textarea 
                 className="w-full h-48 bg-yellow-50 border-none resize-none text-sm text-slate-800 focus:ring-0 p-3 leading-relaxed placeholder:text-yellow-800/30"
                 placeholder="Add your observations, questions, or transformation rules here..."
                 autoFocus
                 value={columnNotes[activeNoteId] || ''}
                 onChange={e => setColumnNotes(p => ({...p, [activeNoteId]: e.target.value}))}
               />
               <div className="bg-yellow-100 px-3 py-1 text-[9px] text-yellow-700 border-t border-yellow-200 text-right">
                   Saved automatically
               </div>
           </div>
       )}

       {/* Enterprise Toolbar */}
       <div className="h-16 border-b border-slate-800 flex items-center px-6 justify-between bg-slate-900/90 backdrop-blur z-30 shadow-sm">
           <div className="flex items-center gap-3">
                <div className="relative">
                    <button 
                        onClick={(e) => { e.stopPropagation(); setShowStrategyMenu(!showStrategyMenu); }}
                        className="bg-slate-800 hover:bg-slate-700 text-white px-3 py-2 rounded-md text-xs font-medium flex items-center gap-2 border border-slate-700"
                    >
                        <Settings2 size={14} /> 
                        Select Algorithms
                    </button>
                    
                    {showStrategyMenu && (
                        <div className="absolute top-full left-0 mt-2 w-72 bg-slate-900 border border-slate-700 rounded-lg shadow-xl p-3 z-50" onClick={e => e.stopPropagation()}>
                            <div className="text-[10px] uppercase font-bold text-slate-500 mb-2">Active Strategies</div>
                            <div className="space-y-1">
                                {(Object.keys(strategies) as Array<keyof typeof strategies>).map(key => {
                                    const algoKey = (key as string).replace('use', '').toUpperCase() as MappingAlgorithm;
                                    const style = ALGO_STYLES[algoKey];
                                    
                                    return (
                                        <div 
                                            key={key} 
                                            className="relative group/strategy"
                                            onMouseEnter={() => setHoveredStrategy(algoKey)}
                                            onMouseLeave={() => setHoveredStrategy(null)}
                                        >
                                            <label className="flex items-center justify-between cursor-pointer p-2 hover:bg-slate-800/80 rounded transition-colors">
                                                <div className="flex items-center gap-2">
                                                    <style.icon size={14} style={{ color: style.color }} />
                                                    <span className="text-xs text-slate-300 group-hover/strategy:text-white">{style.label}</span>
                                                </div>
                                                <input type="checkbox" checked={strategies[key]} onChange={e => setStrategies(p => ({...p, [key]: e.target.checked}))} className="rounded bg-slate-800 border-slate-600 text-blue-600 focus:ring-0" />
                                            </label>

                                            {hoveredStrategy === algoKey && (
                                                <div className="absolute left-full top-0 ml-3 w-56 bg-slate-800 border border-slate-600 rounded-lg shadow-2xl p-3 z-[60] animate-in fade-in slide-in-from-left-2 duration-150 pointer-events-none">
                                                    <div className="flex items-center gap-2 mb-2 border-b border-slate-700 pb-2">
                                                         <style.icon size={14} style={{ color: style.color }} />
                                                         <span className="text-xs font-bold text-white">{style.label}</span>
                                                    </div>
                                                    <p className="text-[10px] text-slate-300 leading-relaxed">
                                                        {style.description}
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}
                </div>

                <button 
                    onClick={() => { setShowStrategyMenu(false); onRunStrategies(strategies); }}
                    disabled={!!processingStatus}
                    className="bg-blue-600 hover:bg-blue-500 text-white px-5 py-2 rounded-md text-sm font-bold shadow-lg shadow-blue-900/20 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed min-w-[160px] justify-center"
                >
                    {processingStatus ? (
                        <> <span className="animate-spin">⏳</span> <span className="truncate max-w-[120px]">{processingStatus}</span> </>
                    ) : (
                        <> <BrainCircuit size={16} /> Run Analysis </>
                    )}
                </button>
           </div>

           {/* Legend */}
           <div className="flex items-center gap-2 text-xs overflow-x-auto max-w-xl no-scrollbar">
               {(Object.entries(visibleAlgos) as [MappingAlgorithm, boolean][]).map(([algo, visible]) => (
                   <button 
                    key={algo}
                    onClick={() => setVisibleAlgos(p => ({...p, [algo]: !p[algo]}))}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded border transition-all shrink-0 ${visible ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-transparent border-transparent text-slate-600 opacity-50'}`}
                   >
                       <div className="w-2 h-2 rounded-full" style={{ backgroundColor: ALGO_STYLES[algo].color }}></div>
                       {ALGO_STYLES[algo].label.split(' ')[0]}
                   </button>
               ))}
           </div>
       </div>

       <div className="flex-1 relative overflow-hidden flex flex-row" ref={containerRef}>
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible">
             {mappings.map(renderConnectorLine)}
          </svg>

          <div className="w-5/12 flex flex-col border-r border-slate-800 bg-slate-900/30">
             <div className="p-3 bg-slate-950/80 border-b border-slate-800 flex justify-between items-center">
                 <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Source Data</span>
                 <span className="text-[10px] bg-slate-800 text-slate-400 px-2 py-1 rounded-full">{sourceTables.flatMap(t => t.columns).length} Cols</span>
             </div>
             <div className="flex-1 overflow-y-auto scroll-panel p-4 space-y-6">
                {sourceTables.map(table => (
                   <div key={table.id} className="bg-slate-900 border border-slate-800 rounded-lg shadow-sm group">
                      <div className="bg-slate-800/50 px-3 py-2 text-sm font-medium text-slate-200 flex items-center justify-between border-b border-slate-800/50">
                         <div className="flex items-center gap-2">
                             <GripVertical size={14} className="text-slate-600" />
                             <span className="truncate">{table.name}</span>
                             {scanningTable === table.id && <span className="animate-spin text-xs">⏳</span>}
                         </div>
                         <div className="flex items-center gap-2">
                             {/* Inspect Button */}
                             <button 
                                onClick={() => onInspect(table.id)}
                                className="text-slate-500 hover:text-blue-400 transition-colors p-1 rounded hover:bg-slate-700"
                                title="Inspect Raw Data"
                            >
                                <Eye size={12} />
                             </button>

                             {/* Deep Scan Button */}
                             <button 
                                onClick={() => handleDeepScanClick(table.id)}
                                disabled={scanningTable === table.id}
                                className="text-slate-500 hover:text-amber-400 transition-colors p-1 rounded hover:bg-slate-700"
                                title="Run Deep Primary Key Scan (Check All Rows)"
                             >
                                <Microscope size={12} />
                             </button>

                             {table.primaryKey && table.primaryKey.length > 0 ? (
                                 <div className="flex items-center gap-1 bg-amber-900/20 text-amber-500 px-1.5 py-0.5 rounded text-[10px] border border-amber-900/30">
                                     <Key size={10} /> <span>PK: {table.primaryKey.join(' + ')}</span>
                                 </div>
                             ) : (
                                 <div className="flex items-center gap-1 bg-slate-800 text-slate-500 px-1.5 py-0.5 rounded text-[10px] border border-slate-700">
                                     <AlertCircle size={10} /> <span>No Unique Key</span>
                                 </div>
                             )}
                         </div>
                      </div>
                      <div className="divide-y divide-slate-800/50">
                         {table.columns.map(col => {
                             const relatedMappings = mappings.filter(m => m.sourceColumnId === col.id);
                             const isConfirmed = relatedMappings.some(m => m.isConfirmed);
                             const isPK = table.primaryKey?.includes(col.name);
                             return (
                             <div 
                                key={col.id} 
                                className={`relative flex items-center justify-between px-3 py-2.5 hover:bg-slate-800 transition-colors ${activeSource === col.id ? 'bg-blue-900/20' : ''}`}
                                onMouseEnter={(e) => handleMouseEnter(e, col)}
                                onMouseLeave={() => setHoveredCol(null)}
                             >
                                 <div className="flex items-center gap-3 min-w-0">
                                     <span className={`flex-shrink-0 text-[9px] px-1.5 py-0.5 rounded border ${col.type === 'NUMBER' ? 'border-blue-900 text-blue-400 bg-blue-900/10' : 'border-slate-700 text-slate-500 bg-slate-800'}`}>{col.type.substring(0,3)}</span>
                                     <div className="flex items-center gap-2 truncate">
                                         <span className={`text-sm truncate ${isConfirmed ? 'text-emerald-400' : 'text-slate-300'}`}>{col.name}</span>
                                         
                                         <button 
                                            onClick={(e) => { e.stopPropagation(); onTogglePrimaryKey(table.id, col.name); }}
                                            className={`p-1 rounded transition-colors ${isPK ? 'text-amber-500 bg-amber-900/20' : 'text-slate-700 hover:text-slate-500 opacity-0 group-hover:opacity-100'}`}
                                            title={isPK ? "Unset Primary Key" : "Set as Primary Key"}
                                         >
                                             <Key size={12} fill={isPK ? "currentColor" : "none"} />
                                         </button>

                                         {renderNoteButton(col.id)}
                                     </div>
                                 </div>
                                 <button 
                                    data-col-id={col.id}
                                    onClick={() => handleDotClick(col.id, 'SOURCE')}
                                    className={`w-3 h-3 rounded-full border-2 transition-all z-30 ${activeSource === col.id ? 'bg-blue-500 border-white scale-125' : isConfirmed ? 'bg-emerald-500 border-emerald-900' : 'bg-slate-800 border-slate-600 hover:border-blue-400'}`}
                                 />
                             </div>
                            )
                         })}
                      </div>
                   </div>
                ))}
             </div>
          </div>
          <div className="w-2/12 bg-slate-950/50 backdrop-blur-sm z-0 pointer-events-none border-r border-slate-800/50"></div>
          <div className="w-5/12 flex flex-col bg-slate-900/30">
             <div className="p-3 bg-slate-950/80 border-b border-slate-800 flex justify-between items-center">
                 <div className="flex flex-col">
                    <span className="text-xs font-bold text-emerald-500 uppercase tracking-widest">Target: {targetTable?.name || 'Schema'}</span>
                    <span className="text-[9px] text-slate-500">Canonical Definition</span>
                 </div>
                 {targetTable && <span className="text-[10px] bg-emerald-900/20 text-emerald-400 px-2 py-1 rounded-full">{targetTable.columns.length} Fields</span>}
             </div>
             <div className="flex-1 overflow-y-auto scroll-panel p-4">
                {targetTable && (
                    <div className="bg-slate-900 border border-emerald-900/20 rounded-lg shadow-sm">
                       <div className="divide-y divide-slate-800/50">
                         {targetTable.columns.map(col => {
                             const incomingMappings = mappings.filter(m => m.targetColumnId === col.id);
                             const confirmedList = incomingMappings.filter(m => m.isConfirmed);
                             
                             // Use IDs to track which tables are mapped
                             const confirmedTableIds = new Set(confirmedList.map(m => getSourceTableId(m.sourceColumnId)));
                             
                             const suggestions = incomingMappings
                                .filter(m => !m.isConfirmed)
                                .filter(m => visibleAlgos[m.algorithm])
                                .filter(m => {
                                    const tableId = getSourceTableId(m.sourceColumnId);
                                    // Only hide suggestions if THIS specific table is already confirmed
                                    return tableId && !confirmedTableIds.has(tableId);
                                })
                                .sort((a, b) => b.confidence - a.confidence);
                             const isMapped = confirmedList.length > 0;

                             return (
                                 <div key={col.id} className="flex flex-col px-3 py-3 hover:bg-slate-800 transition-colors group">
                                     <div className="flex items-center justify-between" onMouseEnter={(e) => handleMouseEnter(e, col)} onMouseLeave={() => setHoveredCol(null)}>
                                         <button 
                                             data-col-id={col.id}
                                             onClick={() => handleDotClick(col.id, 'TARGET')}
                                             className={`w-3 h-3 rounded-full border-2 transition-all mr-4 z-30 ${isMapped ? 'bg-emerald-500 border-white' : suggestions.length > 0 ? 'bg-amber-500 border-amber-200' : 'bg-slate-800 border-slate-600 hover:border-emerald-400'}`}
                                         />
                                         <div className="flex-1 min-w-0 flex items-center justify-between">
                                            <div className="flex flex-col">
                                                <div className="flex items-center gap-2">
                                                    <span className={`text-sm font-medium ${isMapped ? 'text-emerald-200' : 'text-slate-200'}`}>{col.name}</span>
                                                    {renderNoteButton(col.id)}
                                                </div>
                                                {isMapped && <span className="text-[10px] text-emerald-500/70">{confirmedList.length} Source(s) Mapped</span>}
                                            </div>
                                            <span className={`text-[9px] px-1.5 py-0.5 rounded border ml-2 ${col.type === 'NUMBER' ? 'border-blue-900 text-blue-400 bg-blue-900/10' : 'border-slate-700 text-slate-500 bg-slate-800'}`}>{col.type.substring(0,3)}</span>
                                         </div>
                                     </div>
                                     {confirmedList.length > 0 && (
                                         <div className="mt-2 pl-7 flex flex-col gap-1">
                                             {confirmedList.map(m => {
                                                 const src = getSourceColInfo(m.sourceColumnId);
                                                 return (
                                                     <div key={m.id} className="flex items-center justify-between bg-emerald-900/10 border border-emerald-900/30 rounded p-1.5">
                                                         <div className="flex flex-col leading-none">
                                                             <span className="text-[10px] text-emerald-300 font-medium">{src?.name}</span>
                                                             <span className="text-[9px] text-slate-500 mt-0.5">{src?.tableName}</span>
                                                         </div>
                                                         <button onClick={() => removeMapping(m.id)} className="text-slate-500 hover:text-red-400"><X size={12} /></button>
                                                     </div>
                                                 );
                                             })}
                                         </div>
                                     )}
                                     {suggestions.length > 0 && (
                                         <div className="mt-2 pl-7 flex flex-col gap-1.5">
                                             <div className="text-[9px] text-slate-600 uppercase font-bold tracking-wider mt-1 mb-0.5">Suggested Matches</div>
                                             {suggestions.map(s => {
                                                 const srcCol = getSourceColInfo(s.sourceColumnId);
                                                 const style = ALGO_STYLES[s.algorithm];
                                                 return (
                                                     <button key={s.id} onClick={(e) => { e.stopPropagation(); confirmMapping(s); }} className="relative flex items-center justify-between w-full p-1.5 rounded border border-slate-800 bg-slate-900/50 hover:bg-slate-800 hover:border-slate-700 transition-all group/item text-left">
                                                         <div className="flex items-center gap-2 min-w-0">
                                                             <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: style.color }}></div>
                                                             <div className="flex flex-col min-w-0">
                                                                  <span className="text-[10px] text-slate-300 font-medium truncate leading-tight">{srcCol?.name || 'Unknown'}</span>
                                                                  <div className="flex items-center gap-1">
                                                                    <span className="text-[9px] text-slate-500 leading-tight bg-slate-800 px-1 rounded border border-slate-700/50">{srcCol?.tableName}</span>
                                                                    <span className="text-[9px] text-slate-600 leading-tight">• {style.label.split(' ')[0]}</span>
                                                                  </div>
                                                             </div>
                                                         </div>
                                                         <div className="flex items-center gap-2 pl-2 shrink-0">
                                                             <span className="text-[10px] font-bold" style={{ color: style.color }}>{Math.round(s.confidence * 100)}%</span>
                                                             <div className="w-4 h-4 flex items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 opacity-0 group-hover/item:opacity-100 transition-opacity"><Check size={10} /></div>
                                                         </div>
                                                     </button>
                                                 );
                                             })}
                                         </div>
                                     )}
                                 </div>
                             );
                         })}
                       </div>
                    </div>
                )}
             </div>
          </div>
       </div>
    </div>
  );
};
