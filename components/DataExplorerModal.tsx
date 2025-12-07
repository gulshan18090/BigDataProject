
import React, { useState, useEffect, useMemo } from 'react';
import { TableDef } from '../types';
import { X, ArrowUpDown, Filter, Sigma, XCircle, AlertCircle, Database, ChevronLeft, ChevronRight } from 'lucide-react';
import { initDuckDB, registerTable, runQuery } from '../services/duckDbService';

interface DataExplorerModalProps {
  table: TableDef | null;
  onClose: () => void;
}

export const DataExplorerModal: React.FC<DataExplorerModalProps> = ({ table, onClose }) => {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Explorer State
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [showStats, setShowStats] = useState(false);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const ROWS_PER_PAGE = 100;

  useEffect(() => {
    if (table) {
        loadData();
    } else {
        setData([]);
        setSortConfig(null);
        setFilters({});
        setShowStats(false);
        setCurrentPage(1);
    }
  }, [table]);

  const loadData = async () => {
      if (!table) return;
      setLoading(true);
      setError(null);
      try {
          await initDuckDB();
          await registerTable(table);
          // Limit to 5000 rows for performance in the preview modal
          const res = await runQuery(`SELECT * FROM "${table.name}" LIMIT 5000`);
          setData(res);
      } catch (e: any) {
          console.error(e);
          setError(e.message);
      } finally {
          setLoading(false);
      }
  };

  const handleSort = (key: string) => {
      let direction: 'asc' | 'desc' = 'asc';
      if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
          direction = 'desc';
      }
      setSortConfig({ key, direction });
  };

  const filteredSortedData = useMemo(() => {
      let processed = [...data];

      // 1. Filter
      const activeFilters = (Object.entries(filters) as [string, string][]).filter(([_, val]) => val.trim() !== '');
      if (activeFilters.length > 0) {
          processed = processed.filter(row => {
              return activeFilters.every(([key, filterVal]) => {
                  const cellVal = String(row[key] ?? '').toLowerCase();
                  return cellVal.includes(filterVal.toLowerCase());
              });
          });
      }

      // 2. Sort
      if (sortConfig) {
          processed.sort((a, b) => {
              const valA = a[sortConfig.key];
              const valB = b[sortConfig.key];
              
              if (valA === null) return 1;
              if (valB === null) return -1;

              if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
              if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
              return 0;
          });
      }

      return processed;
  }, [data, sortConfig, filters]);

  // Pagination Logic
  const totalPages = Math.ceil(filteredSortedData.length / ROWS_PER_PAGE);
  const visibleData = useMemo(() => {
      const start = (currentPage - 1) * ROWS_PER_PAGE;
      return filteredSortedData.slice(start, start + ROWS_PER_PAGE);
  }, [filteredSortedData, currentPage]);

  const columnStats = useMemo(() => {
      if (!showStats || data.length === 0) return {};
      
      const keys = Object.keys(data[0]);
      const stats: Record<string, { min: any, max: any, mean: number | null, nulls: number, unique: number }> = {};

      keys.forEach(key => {
          const values = data.map(row => row[key]);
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
  }, [data, showStats]);

  if (!table) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-8 animate-in fade-in duration-200">
        <div className="bg-slate-900 w-full h-full max-w-6xl max-h-[90vh] rounded-xl border border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950">
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-blue-900/20 rounded-lg text-blue-400">
                        <Database size={20} />
                    </div>
                    <div>
                        <h2 className="text-lg font-bold text-white flex items-center gap-2">
                            Data Explorer: <span className="text-blue-400">{table.name}</span>
                        </h2>
                        <p className="text-xs text-slate-500 flex items-center gap-2">
                            {loading ? 'Loading...' : `${data.length} rows loaded (Limit 5000)`} • {table.columns.length} columns
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                     <button 
                        onClick={() => setShowStats(!showStats)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs font-medium border transition-colors ${showStats ? 'bg-purple-900/30 text-purple-400 border-purple-500/50' : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'}`}
                    >
                        <Sigma size={14} /> Column Stats
                    </button>
                    <div className="h-6 w-px bg-slate-800"></div>
                    <button onClick={onClose} className="p-2 hover:bg-red-900/30 text-slate-400 hover:text-red-400 rounded-full transition-colors">
                        <X size={20} />
                    </button>
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-auto bg-slate-950 relative flex flex-col">
               {loading ? (
                   <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                       <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
                       <div className="text-sm text-slate-400">Loading DuckDB...</div>
                   </div>
               ) : error ? (
                   <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-red-400">
                       <AlertCircle size={32} />
                       <div className="font-bold">Error Loading Data</div>
                       <div className="text-xs font-mono bg-slate-900 p-2 rounded border border-red-900/30">{error}</div>
                   </div>
               ) : (
                   <div className="flex-1 overflow-auto relative">
                       <table className="w-full text-left border-collapse">
                           <thead className="sticky top-0 bg-slate-800 text-xs font-bold text-slate-300 shadow-sm z-10">
                               <tr>
                                   {Object.keys(data[0] || {}).map(key => (
                                       <th key={key} className="border-b border-slate-700 whitespace-nowrap bg-slate-800 min-w-[150px] p-0 align-top group">
                                           <div className="flex flex-col">
                                               {/* Header Top: Label + Sort */}
                                               <div 
                                                    className="flex items-center justify-between px-4 py-2 cursor-pointer hover:bg-slate-700 transition-colors"
                                                    onClick={() => handleSort(key)}
                                               >
                                                   <span className="truncate text-slate-200">{key}</span>
                                                   <div className={`flex items-center ${sortConfig?.key === key ? 'text-blue-400' : 'text-slate-600 group-hover:text-slate-400'}`}>
                                                       <ArrowUpDown size={12} />
                                                   </div>
                                               </div>
                                               
                                               {/* Stats Row */}
                                               {showStats && columnStats[key] && (
                                                   <div className="px-4 py-2 bg-slate-900/80 border-t border-slate-800/50 text-[9px] text-slate-400 font-mono space-y-1 border-b border-slate-800">
                                                       <div className="flex justify-between"><span>Uniq:</span> <span className="text-purple-300">{columnStats[key].unique}</span></div>
                                                       <div className="flex justify-between"><span>Null:</span> <span className={columnStats[key].nulls > 0 ? "text-red-400" : "text-slate-500"}>{columnStats[key].nulls}</span></div>
                                                       {columnStats[key].mean !== null && (
                                                           <>
                                                            <div className="flex justify-between"><span>Avg:</span> <span className="text-cyan-300">{columnStats[key].mean?.toFixed(2)}</span></div>
                                                            <div className="flex justify-between text-slate-500"><span>Min:</span> <span>{columnStats[key].min}</span></div>
                                                            <div className="flex justify-between text-slate-500"><span>Max:</span> <span>{columnStats[key].max}</span></div>
                                                           </>
                                                       )}
                                                   </div>
                                               )}

                                               {/* Filter Input */}
                                               <div className="px-2 pb-2 bg-slate-800 pt-1">
                                                   <div className="relative">
                                                       <div className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none">
                                                           <Filter size={8} />
                                                       </div>
                                                       <input 
                                                            type="text" 
                                                            placeholder="Filter..."
                                                            value={filters[key] || ''}
                                                            onChange={(e) => { setFilters(p => ({...p, [key]: e.target.value})); setCurrentPage(1); }}
                                                            className="w-full bg-slate-900 border border-slate-700 rounded px-2 pl-5 py-1 text-[10px] text-slate-200 focus:border-blue-500 focus:outline-none placeholder:text-slate-600"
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
                                   <tr key={i} className="hover:bg-slate-800/30 transition-colors">
                                       {Object.keys(data[0] || {}).map((key, j) => (
                                           <td key={j} className="px-4 py-2 whitespace-nowrap truncate max-w-xs border-r border-slate-800/30 text-xs">
                                               {row[key] === null ? <span className="text-slate-600 italic">NULL</span> : String(row[key])}
                                           </td>
                                       ))}
                                   </tr>
                               ))}
                           </tbody>
                       </table>
                   </div>
               )}
            </div>
            
            {/* Pagination Footer */}
            {!loading && !error && data.length > 0 && (
               <div className="border-t border-slate-800 bg-slate-950 p-3 flex items-center justify-center gap-4 text-xs z-20">
                   <button 
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 hover:border-slate-500 transition-all"
                   >
                       <ChevronLeft size={16} />
                   </button>
                   <span className="text-slate-400 font-mono">Page <span className="text-white font-bold">{currentPage}</span> of {totalPages}</span>
                   <button 
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed border border-slate-700 hover:border-slate-500 transition-all"
                   >
                       <ChevronRight size={16} />
                   </button>
               </div>
            )}
        </div>
    </div>
  );
};
