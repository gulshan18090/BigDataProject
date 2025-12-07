import React, { useState } from 'react';
import { pipelineExporter, ExportOptions, ExportedCode } from '../services/pipelineExporter';
import { PipelineConfig } from '../services/pipelineEngine';

interface ExportPipelineModalProps {
  config: PipelineConfig;
  onClose: () => void;
}

export const ExportPipelineModal: React.FC<ExportPipelineModalProps> = ({ config, onClose }) => {
  const [format, setFormat] = useState<ExportOptions['format']>('python');
  const [includeComments, setIncludeComments] = useState(true);
  const [includeValidation, setIncludeValidation] = useState(false);
  const [copied, setCopied] = useState(false);
  
  const exportedCode = pipelineExporter.exportPipeline(config, {
    format,
    includeComments,
    includeDataValidation: includeValidation
  });
  
  const handleCopy = () => {
    navigator.clipboard.writeText(exportedCode.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  
  const handleDownload = () => {
    const extension = format === 'sql' || format === 'dbt' ? 'sql' : 'py';
    const blob = new Blob([exportedCode.code], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pipeline.${extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };
  
  const formatOptions: { value: ExportOptions['format']; label: string; icon: string; description: string }[] = [
    { value: 'python', label: 'Python (DuckDB)', icon: '🐍', description: 'Uses DuckDB for fast in-memory processing' },
    { value: 'pandas', label: 'Python (Pandas)', icon: '🐼', description: 'Pure Pandas implementation' },
    { value: 'spark', label: 'PySpark', icon: '⚡', description: 'Distributed processing with Apache Spark' },
    { value: 'sql', label: 'SQL', icon: '🗃️', description: 'Standard SQL with CTEs' },
    { value: 'dbt', label: 'dbt Model', icon: '📦', description: 'dbt transformation model' }
  ];
  
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-slate-900 rounded-xl border border-slate-700 w-full max-w-4xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-800 border-b border-slate-700 flex items-center justify-between rounded-t-xl">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              📤 Export Pipeline as Code
            </h2>
            <p className="text-slate-400 text-sm mt-1">
              Generate executable code from your visual pipeline
            </p>
          </div>
          <button 
            onClick={onClose} 
            className="text-slate-400 hover:text-white text-2xl"
          >
            ×
          </button>
        </div>
        
        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar */}
          <div className="w-64 bg-slate-800/50 border-r border-slate-700 p-4 space-y-4">
            {/* Format Selection */}
            <div>
              <label className="text-slate-300 text-sm font-medium block mb-2">Export Format</label>
              <div className="space-y-2">
                {formatOptions.map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setFormat(opt.value)}
                    className={`w-full text-left p-3 rounded-lg transition-all ${
                      format === opt.value
                        ? 'bg-indigo-500/20 border-2 border-indigo-500 text-white'
                        : 'bg-slate-700/50 border-2 border-transparent text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span>{opt.icon}</span>
                      <span className="font-medium">{opt.label}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{opt.description}</p>
                  </button>
                ))}
              </div>
            </div>
            
            {/* Options */}
            <div className="border-t border-slate-700 pt-4">
              <label className="text-slate-300 text-sm font-medium block mb-2">Options</label>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeComments}
                    onChange={(e) => setIncludeComments(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-700 text-indigo-500"
                  />
                  Include comments
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeValidation}
                    onChange={(e) => setIncludeValidation(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-700 text-indigo-500"
                  />
                  Include data validation
                </label>
              </div>
            </div>
            
            {/* Dependencies */}
            {exportedCode.dependencies.length > 0 && (
              <div className="border-t border-slate-700 pt-4">
                <label className="text-slate-300 text-sm font-medium block mb-2">Dependencies</label>
                <div className="flex flex-wrap gap-1">
                  {exportedCode.dependencies.map(dep => (
                    <span key={dep} className="px-2 py-1 bg-slate-700 rounded text-xs text-slate-300">
                      {dep}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
          
          {/* Code Preview */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Code Actions */}
            <div className="px-4 py-2 bg-slate-800/50 border-b border-slate-700 flex items-center justify-between">
              <div className="text-sm text-slate-400">
                {exportedCode.language === 'python' ? 'Python' : 'SQL'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className={`px-3 py-1.5 rounded text-sm font-medium transition-colors ${
                    copied 
                      ? 'bg-green-500 text-white' 
                      : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                  }`}
                >
                  {copied ? '✓ Copied!' : '📋 Copy'}
                </button>
                <button
                  onClick={handleDownload}
                  className="px-3 py-1.5 bg-indigo-500 text-white rounded text-sm font-medium hover:bg-indigo-600 transition-colors"
                >
                  ⬇️ Download
                </button>
              </div>
            </div>
            
            {/* Code Content */}
            <div className="flex-1 overflow-auto">
              <pre className="p-4 text-sm font-mono text-slate-300 whitespace-pre-wrap">
                <code>{exportedCode.code}</code>
              </pre>
            </div>
            
            {/* Instructions */}
            <div className="px-4 py-3 bg-slate-800/50 border-t border-slate-700">
              <div className="text-xs text-slate-400 font-medium mb-2">Instructions:</div>
              <ul className="space-y-1">
                {exportedCode.instructions.map((inst, i) => (
                  <li key={i} className="text-xs text-slate-400 flex items-start gap-2">
                    <span className="text-indigo-400">{i + 1}.</span>
                    {inst}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExportPipelineModal;
