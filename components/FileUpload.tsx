
import React from 'react';
import { UploadCloud, FileText, Trash2, Database, Table as TableIcon, Eye } from 'lucide-react';
import { parseCSV } from '../services/csvService';
import { TableDef } from '../types';

interface FileUploadProps {
  onSourceUpload: (tables: TableDef[]) => void;
  onTargetUpload: (table: TableDef) => void;
  sourceTables: TableDef[];
  targetTable: TableDef | null;
  onRemoveSource: (tableId: string) => void;
  onRemoveTarget: () => void;
  onInspect: (tableId: string) => void;
}

export const FileUpload: React.FC<FileUploadProps> = ({ 
  onSourceUpload, 
  onTargetUpload,
  sourceTables,
  targetTable,
  onRemoveSource,
  onRemoveTarget,
  onInspect
}) => {

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, type: 'SOURCE' | 'TARGET') => {
     if (e.target.files && e.target.files.length > 0) {
        const files = Array.from(e.target.files) as File[];
        if (type === 'SOURCE') {
            const tables = await Promise.all(files.map(f => parseCSV(f, 'SOURCE')));
            onSourceUpload(tables);
        } else {
            const table = await parseCSV(files[0], 'TARGET');
            onTargetUpload(table);
        }
        // Reset input so same file can be selected again if needed
        e.target.value = '';
     }
  };

  return (
    <div className="w-full max-w-6xl mx-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-8 h-full max-h-[80vh]">
       {/* Source Card */}
       <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl flex flex-col shadow-xl backdrop-blur-sm overflow-hidden">
          <div className="p-6 border-b border-slate-700/50 flex flex-col items-center text-center bg-slate-800/80">
              <div className="bg-blue-900/20 p-3 rounded-full mb-3">
                 <Database size={28} className="text-blue-400" />
              </div>
              <h3 className="text-lg font-bold text-white">Source Datasets</h3>
              <p className="text-slate-400 mb-4 text-xs max-w-xs">Upload multiple CSV files containing your raw input data (MDT, DST, Logs).</p>
              
              <label className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg cursor-pointer transition-all text-sm font-semibold flex items-center gap-2 shadow-lg shadow-blue-900/20">
                 <UploadCloud size={16} />
                 Add Source CSVs
                 <input type="file" multiple accept=".csv" className="hidden" onChange={(e) => handleFileChange(e, 'SOURCE')} />
              </label>
          </div>
          
          <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-slate-900/30">
              {sourceTables.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-600 text-xs italic dashed-border border-2 border-slate-800 rounded-lg m-4 p-8">
                      No files added yet.
                  </div>
              ) : (
                  sourceTables.map(table => (
                      <div key={table.id} className="group flex items-center justify-between bg-slate-800 border border-slate-700 p-3 rounded-lg hover:border-blue-500/50 transition-colors">
                          <div className="flex items-center gap-3 overflow-hidden">
                              <div className="bg-blue-900/20 p-2 rounded text-blue-400">
                                  <FileText size={18} />
                              </div>
                              <div className="flex flex-col min-w-0">
                                  <span className="text-sm text-slate-200 font-medium truncate">{table.name}</span>
                                  <span className="text-[10px] text-slate-500">{table.rowCount?.toLocaleString()} rows • {table.columns.length} cols</span>
                              </div>
                          </div>
                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button 
                                onClick={() => onInspect(table.id)}
                                className="text-slate-500 hover:text-blue-400 p-2 rounded hover:bg-slate-700/50 transition-colors"
                                title="Inspect Data"
                            >
                                <Eye size={16} />
                            </button>
                            <button 
                                onClick={() => onRemoveSource(table.id)}
                                className="text-slate-500 hover:text-red-400 p-2 rounded hover:bg-slate-700/50 transition-colors"
                                title="Remove File"
                            >
                                <Trash2 size={16} />
                            </button>
                          </div>
                      </div>
                  ))
              )}
          </div>
          {sourceTables.length > 0 && (
              <div className="p-2 bg-slate-800 border-t border-slate-700 text-[10px] text-center text-slate-500">
                  {sourceTables.length} file(s) ready for mapping
              </div>
          )}
       </div>

       {/* Target Card */}
       <div className="bg-slate-800/50 border border-slate-700/50 rounded-xl flex flex-col shadow-xl backdrop-blur-sm overflow-hidden">
          <div className="p-6 border-b border-slate-700/50 flex flex-col items-center text-center bg-slate-800/80">
              <div className="bg-emerald-900/20 p-3 rounded-full mb-3">
                 <TableIcon size={28} className="text-emerald-400" />
              </div>
              <h3 className="text-lg font-bold text-white">Target Schema</h3>
              <p className="text-slate-400 mb-4 text-xs max-w-xs">Upload the 'Gold Standard' CSV template that defines your output structure.</p>
              
              <label className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg cursor-pointer transition-all text-sm font-semibold flex items-center gap-2 shadow-lg shadow-emerald-900/20">
                 <UploadCloud size={16} />
                 {targetTable ? 'Replace Target CSV' : 'Select Target CSV'}
                 <input type="file" accept=".csv" className="hidden" onChange={(e) => handleFileChange(e, 'TARGET')} />
              </label>
          </div>

          <div className="flex-1 overflow-y-auto p-4 bg-slate-900/30">
              {!targetTable ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-600 text-xs italic dashed-border border-2 border-slate-800 rounded-lg m-4 p-8">
                      No target schema defined.
                  </div>
              ) : (
                  <div className="group flex items-center justify-between bg-slate-800 border border-emerald-900/30 p-3 rounded-lg shadow-sm relative overflow-hidden">
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-emerald-500"></div>
                      <div className="flex items-center gap-3 overflow-hidden pl-2">
                          <div className="bg-emerald-900/20 p-2 rounded text-emerald-400">
                              <TableIcon size={18} />
                          </div>
                          <div className="flex flex-col min-w-0">
                              <span className="text-sm text-slate-200 font-medium truncate">{targetTable.name}</span>
                              <span className="text-[10px] text-slate-500">{targetTable.columns.length} columns defined</span>
                          </div>
                      </div>
                      <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button 
                                onClick={() => onInspect(targetTable.id)}
                                className="text-slate-500 hover:text-emerald-400 p-2 rounded hover:bg-slate-700/50 transition-colors"
                                title="Inspect Target Data"
                            >
                                <Eye size={16} />
                          </button>
                          <button 
                            onClick={onRemoveTarget}
                            className="text-slate-500 hover:text-red-400 p-2 rounded hover:bg-slate-700/50 transition-colors"
                            title="Clear Target"
                          >
                              <Trash2 size={16} />
                          </button>
                      </div>
                  </div>
              )}
          </div>
       </div>
    </div>
  );
};
