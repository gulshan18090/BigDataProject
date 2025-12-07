/**
 * Metadata Viewer Component
 * 
 * Displays rich column metadata for AI-powered mapping.
 * Shows statistics, patterns, semantic types, correlations.
 */

import React from 'react';
import { TableMetadata, ColumnMetadata } from '../services/metadataService';

interface MetadataViewerProps {
  metadata: TableMetadata | null;
  onClose: () => void;
}

export const MetadataViewer: React.FC<MetadataViewerProps> = ({ metadata, onClose }) => {
  if (!metadata) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <div className="bg-gray-800 rounded-lg p-6 max-w-2xl">
          <p className="text-gray-400">No metadata available. Upload a file first.</p>
          <button onClick={onClose} className="mt-4 px-4 py-2 bg-blue-600 rounded">Close</button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 overflow-auto p-4">
      <div className="bg-gray-800 rounded-lg w-full max-w-6xl max-h-[90vh] overflow-auto">
        {/* Header */}
        <div className="sticky top-0 bg-gray-900 p-4 border-b border-gray-700 flex justify-between items-center">
          <div>
            <h2 className="text-xl font-bold text-white">📊 AI Metadata Analysis</h2>
            <p className="text-sm text-gray-400">{metadata.tableName} • {metadata.rowCount} rows • {metadata.columnCount} columns</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white text-2xl">&times;</button>
        </div>

        <div className="p-4 space-y-6">
          {/* Summary Stats */}
          <div className="grid grid-cols-4 gap-4">
            <StatCard label="Total Rows" value={metadata.rowCount.toLocaleString()} icon="📈" />
            <StatCard label="Total Columns" value={metadata.columnCount.toString()} icon="📊" />
            <StatCard label="Numeric Columns" value={metadata.columns.filter(c => c.inferredType.primary === 'integer' || c.inferredType.primary === 'float').length.toString()} icon="🔢" />
            <StatCard label="Strong Correlations" value={metadata.correlations.strongCorrelations.length.toString()} icon="🔗" />
          </div>

          {/* Correlations */}
          {metadata.correlations.strongCorrelations.length > 0 && (
            <div className="bg-gray-700/50 rounded-lg p-4">
              <h3 className="text-lg font-semibold text-white mb-3">🔗 Strong Correlations Detected</h3>
              <div className="space-y-2">
                {metadata.correlations.strongCorrelations.map((c, i) => (
                  <div key={i} className="flex items-center gap-3 text-sm">
                    <span className="text-cyan-400 font-mono">{c.col1}</span>
                    <span className="text-gray-500">↔</span>
                    <span className="text-cyan-400 font-mono">{c.col2}</span>
                    <span className={`ml-auto font-bold ${c.correlation > 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {(c.correlation * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Column Details */}
          <div>
            <h3 className="text-lg font-semibold text-white mb-3">📋 Column Analysis</h3>
            <div className="space-y-4">
              {metadata.columns.map(col => (
                <ColumnCard key={col.columnIndex} column={col} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- Sub-components ---

const StatCard: React.FC<{ label: string; value: string; icon: string }> = ({ label, value, icon }) => (
  <div className="bg-gray-700/50 rounded-lg p-4 text-center">
    <div className="text-3xl mb-2">{icon}</div>
    <div className="text-2xl font-bold text-white">{value}</div>
    <div className="text-xs text-gray-400">{label}</div>
  </div>
);

const ColumnCard: React.FC<{ column: ColumnMetadata }> = ({ column }) => {
  const [expanded, setExpanded] = React.useState(false);

  const typeColor = {
    integer: 'bg-blue-500',
    float: 'bg-purple-500',
    string: 'bg-green-500',
    date: 'bg-yellow-500',
    datetime: 'bg-orange-500',
    boolean: 'bg-pink-500',
    mixed: 'bg-gray-500',
  }[column.inferredType.primary] || 'bg-gray-500';

  const qualityColor = column.quality.completeness > 0.95 ? 'text-green-400' :
                       column.quality.completeness > 0.8 ? 'text-yellow-400' : 'text-red-400';

  return (
    <div className="bg-gray-700/30 rounded-lg border border-gray-600 overflow-hidden">
      {/* Header Row */}
      <div 
        className="p-3 flex items-center gap-3 cursor-pointer hover:bg-gray-700/50"
        onClick={() => setExpanded(!expanded)}
      >
        {/* Type Badge */}
        <span className={`px-2 py-1 text-xs rounded ${typeColor} text-white font-mono`}>
          {column.inferredType.primary.toUpperCase()}
        </span>
        
        {/* Column Name */}
        <span className="font-mono text-white font-medium">{column.columnName}</span>
        
        {/* Semantic Type */}
        {column.semanticType.type !== 'unknown' && (
          <span className="px-2 py-0.5 text-xs bg-cyan-900 text-cyan-300 rounded">
            {column.semanticType.type}
          </span>
        )}
        
        {/* Quality Indicator */}
        <span className={`ml-auto text-sm ${qualityColor}`}>
          {Math.round(column.quality.completeness * 100)}% complete
        </span>
        
        {/* Expand Icon */}
        <span className="text-gray-400">{expanded ? '▼' : '▶'}</span>
      </div>

      {/* Expanded Details */}
      {expanded && (
        <div className="p-4 border-t border-gray-600 bg-gray-800/50 space-y-4">
          {/* AI Description */}
          <div>
            <label className="text-xs text-gray-400 uppercase tracking-wider">AI Analysis</label>
            <p className="text-sm text-gray-200 mt-1">{column.aiDescription}</p>
          </div>

          {/* Statistics (if numeric) */}
          {column.statistics && (
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wider">Statistics</label>
              <div className="grid grid-cols-5 gap-2 mt-2">
                <MiniStat label="Min" value={column.statistics.min} />
                <MiniStat label="Max" value={column.statistics.max} />
                <MiniStat label="Mean" value={column.statistics.mean} />
                <MiniStat label="Std" value={column.statistics.std} />
                <MiniStat label="Outliers" value={column.statistics.outliers.count} />
              </div>
              
              {/* Histogram */}
              {column.statistics.histogram.length > 0 && (
                <div className="mt-3">
                  <label className="text-xs text-gray-400">Distribution</label>
                  <div className="flex items-end h-16 gap-0.5 mt-1">
                    {column.statistics.histogram.map((h, i) => {
                      const maxCount = Math.max(...column.statistics!.histogram.map(b => b.count));
                      const height = maxCount > 0 ? (h.count / maxCount) * 100 : 0;
                      return (
                        <div 
                          key={i} 
                          className="flex-1 bg-blue-500 rounded-t" 
                          style={{ height: `${height}%` }}
                          title={`${h.bucket}: ${h.count}`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Categorical (if string) */}
          {column.categorical && (
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wider">Top Values</label>
              <div className="flex flex-wrap gap-2 mt-2">
                {column.categorical.topValues.slice(0, 5).map((v, i) => (
                  <span key={i} className="px-2 py-1 bg-gray-700 rounded text-xs text-gray-200">
                    {v.value} <span className="text-gray-500">({v.percentage}%)</span>
                  </span>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-2">
                {column.categorical.uniqueCount} unique values • 
                Cardinality: {(column.categorical.uniqueRatio * 100).toFixed(1)}% •
                Entropy: {column.categorical.entropy.toFixed(2)}
              </p>
            </div>
          )}

          {/* Temporal (if date) */}
          {column.temporal && column.temporal.format !== 'unknown' && (
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wider">Temporal Profile</label>
              <p className="text-sm text-gray-200 mt-1">
                Format: <code className="bg-gray-700 px-1 rounded">{column.temporal.format}</code> • 
                Range: {column.temporal.minDate} to {column.temporal.maxDate} ({column.temporal.range})
              </p>
            </div>
          )}

          {/* Patterns */}
          {column.patterns.length > 0 && (
            <div>
              <label className="text-xs text-gray-400 uppercase tracking-wider">Detected Patterns</label>
              <div className="flex flex-wrap gap-2 mt-2">
                {column.patterns.map((p, i) => (
                  <span key={i} className="px-2 py-1 bg-purple-900/50 border border-purple-500 rounded text-xs text-purple-200">
                    {p.pattern} ({p.matchPercentage}%)
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Data Quality */}
          <div>
            <label className="text-xs text-gray-400 uppercase tracking-wider">Data Quality</label>
            <div className="grid grid-cols-4 gap-2 mt-2 text-xs">
              <div className="bg-gray-700/50 p-2 rounded text-center">
                <div className={column.quality.nullPercentage > 10 ? 'text-red-400' : 'text-green-400'}>
                  {column.quality.nullPercentage.toFixed(1)}%
                </div>
                <div className="text-gray-500">Nulls</div>
              </div>
              <div className="bg-gray-700/50 p-2 rounded text-center">
                <div className="text-blue-400">{(column.quality.completeness * 100).toFixed(1)}%</div>
                <div className="text-gray-500">Complete</div>
              </div>
              <div className="bg-gray-700/50 p-2 rounded text-center">
                <div className="text-purple-400">{(column.quality.validity * 100).toFixed(1)}%</div>
                <div className="text-gray-500">Valid</div>
              </div>
              <div className="bg-gray-700/50 p-2 rounded text-center">
                <div className="text-yellow-400">{column.quality.duplicatePercentage.toFixed(1)}%</div>
                <div className="text-gray-500">Duplicates</div>
              </div>
            </div>
          </div>

          {/* Sample Values */}
          <div>
            <label className="text-xs text-gray-400 uppercase tracking-wider">Sample Values</label>
            <div className="flex flex-wrap gap-1 mt-2">
              {column.sampleValues.map((v, i) => (
                <code key={i} className="px-2 py-0.5 bg-gray-700 rounded text-xs text-gray-300">
                  {String(v).substring(0, 30)}
                </code>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const MiniStat: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className="bg-gray-700/50 p-2 rounded text-center">
    <div className="text-sm font-mono text-white">
      {typeof value === 'number' ? (value > 1000 ? value.toExponential(2) : value.toFixed(2)) : value}
    </div>
    <div className="text-xs text-gray-500">{label}</div>
  </div>
);

export default MetadataViewer;
