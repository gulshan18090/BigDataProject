import React, { useMemo } from 'react';
import { dataLineageService, DataLineage } from '../services/dataLineage';

interface DataLineageViewerProps {
  lineage: DataLineage;
  onClose?: () => void;
}

export const DataLineageViewer: React.FC<DataLineageViewerProps> = ({ lineage, onClose }) => {
  const [selectedNode, setSelectedNode] = React.useState<string | null>(null);
  const [view, setView] = React.useState<'graph' | 'mermaid' | 'table'>('graph');
  
  const nodesByType = useMemo(() => {
    const grouped: Record<string, typeof lineage.nodes> = {};
    for (const node of lineage.nodes) {
      if (!grouped[node.type]) grouped[node.type] = [];
      grouped[node.type].push(node);
    }
    return grouped;
  }, [lineage.nodes]);
  
  const getNodeColor = (type: string) => {
    switch (type) {
      case 'source': return 'bg-blue-500/20 border-blue-500 text-blue-400';
      case 'transform': return 'bg-orange-500/20 border-orange-500 text-orange-400';
      case 'join': return 'bg-purple-500/20 border-purple-500 text-purple-400';
      case 'output': return 'bg-green-500/20 border-green-500 text-green-400';
      case 'column': return 'bg-slate-500/20 border-slate-500 text-slate-400';
      default: return 'bg-gray-500/20 border-gray-500 text-gray-400';
    }
  };
  
  const getNodeIcon = (type: string) => {
    switch (type) {
      case 'source': return '📁';
      case 'transform': return '⚙️';
      case 'join': return '🔗';
      case 'output': return '📤';
      case 'column': return '📊';
      default: return '📦';
    }
  };
  
  const selectedNodeData = selectedNode 
    ? lineage.nodes.find(n => n.id === selectedNode)
    : null;
    
  const incomingEdges = selectedNode
    ? lineage.edges.filter(e => e.target === selectedNode)
    : [];
    
  const outgoingEdges = selectedNode
    ? lineage.edges.filter(e => e.source === selectedNode)
    : [];
  
  const mermaidCode = useMemo(() => {
    const lines = ['graph LR'];
    
    // Add nodes
    for (const node of lineage.nodes) {
      let shape = '';
      switch (node.type) {
        case 'source': shape = `[(${node.name})]`; break;
        case 'transform': shape = `{{${node.name}}}`; break;
        case 'join': shape = `{${node.name}}`; break;
        case 'output': shape = `[[${node.name}]]`; break;
        default: shape = `[${node.name}]`;
      }
      lines.push(`    ${node.id.replace(/[^a-zA-Z0-9]/g, '_')}${shape}`);
    }
    
    // Add edges
    for (const edge of lineage.edges) {
      const sourceId = edge.source.replace(/[^a-zA-Z0-9]/g, '_');
      const targetId = edge.target.replace(/[^a-zA-Z0-9]/g, '_');
      lines.push(`    ${sourceId} -->|${edge.operation}| ${targetId}`);
    }
    
    return lines.join('\n');
  }, [lineage]);
  
  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 bg-slate-800 border-b border-slate-700 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            🌳 Data Lineage
          </h2>
          <p className="text-slate-400 text-sm mt-1">
            Track data flow and transformations • Version {lineage.version}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex bg-slate-700 rounded-lg p-1">
            {(['graph', 'mermaid', 'table'] as const).map(v => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`px-3 py-1 rounded text-sm transition-colors ${
                  view === v 
                    ? 'bg-indigo-500 text-white' 
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {v.charAt(0).toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
          {onClose && (
            <button onClick={onClose} className="text-slate-400 hover:text-white text-xl">×</button>
          )}
        </div>
      </div>
      
      <div className="flex h-[500px]">
        {/* Main View */}
        <div className="flex-1 overflow-auto p-4">
          {view === 'graph' && (
            <div className="space-y-6">
              {/* Legend */}
              <div className="flex flex-wrap gap-3">
                {['source', 'transform', 'join', 'output', 'column'].map(type => (
                  <div key={type} className="flex items-center gap-2 text-sm">
                    <span className={`w-4 h-4 rounded border ${getNodeColor(type)}`} />
                    <span className="text-slate-400 capitalize">{type}</span>
                  </div>
                ))}
              </div>
              
              {/* Layered Graph */}
              {Object.entries(nodesByType).map(([type, nodes]) => (
                <div key={type}>
                  <div className="text-slate-500 text-xs uppercase tracking-wide mb-2 flex items-center gap-2">
                    {getNodeIcon(type)} {type}s ({nodes.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {nodes.map(node => (
                      <button
                        key={node.id}
                        onClick={() => setSelectedNode(node.id === selectedNode ? null : node.id)}
                        className={`px-3 py-2 rounded-lg border transition-all ${getNodeColor(node.type)} ${
                          selectedNode === node.id ? 'ring-2 ring-indigo-500' : 'hover:opacity-80'
                        }`}
                      >
                        <div className="font-medium text-sm">{node.name}</div>
                        {node.timestamp && (
                          <div className="text-xs opacity-60 mt-0.5">
                            {new Date(node.timestamp).toLocaleTimeString()}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              
              {/* Edges Visualization */}
              {lineage.edges.length > 0 && (
                <div className="mt-6">
                  <div className="text-slate-500 text-xs uppercase tracking-wide mb-2">
                    🔀 Connections ({lineage.edges.length})
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {lineage.edges.slice(0, 20).map((edge, i) => {
                      const source = lineage.nodes.find(n => n.id === edge.source);
                      const target = lineage.nodes.find(n => n.id === edge.target);
                      return (
                        <div 
                          key={i}
                          className="flex items-center gap-2 text-xs bg-slate-800 rounded p-2"
                        >
                          <span className="text-slate-300">{source?.name || edge.source}</span>
                          <span className="text-indigo-400">→ {edge.operation} →</span>
                          <span className="text-slate-300">{target?.name || edge.target}</span>
                        </div>
                      );
                    })}
                    {lineage.edges.length > 20 && (
                      <div className="text-slate-500 text-xs col-span-2 text-center py-2">
                        ... and {lineage.edges.length - 20} more connections
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          
          {view === 'mermaid' && (
            <div className="space-y-4">
              <div className="text-slate-400 text-sm">
                Copy this code to render in any Mermaid-compatible viewer
              </div>
              <div className="relative">
                <pre className="bg-slate-800 rounded-lg p-4 text-sm text-slate-300 overflow-auto max-h-[400px]">
                  {mermaidCode}
                </pre>
                <button
                  onClick={() => navigator.clipboard.writeText(mermaidCode)}
                  className="absolute top-2 right-2 px-2 py-1 bg-slate-700 hover:bg-slate-600 rounded text-xs text-slate-300"
                >
                  Copy
                </button>
              </div>
            </div>
          )}
          
          {view === 'table' && (
            <div className="space-y-4">
              {/* Nodes Table */}
              <div>
                <h3 className="text-white font-medium mb-2">Nodes ({lineage.nodes.length})</h3>
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-800">
                        <th className="text-left p-2 text-slate-400">ID</th>
                        <th className="text-left p-2 text-slate-400">Name</th>
                        <th className="text-left p-2 text-slate-400">Type</th>
                        <th className="text-left p-2 text-slate-400">Metadata</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lineage.nodes.map(node => (
                        <tr key={node.id} className="border-t border-slate-700">
                          <td className="p-2 text-slate-500 font-mono text-xs">{node.id}</td>
                          <td className="p-2 text-white">{node.name}</td>
                          <td className="p-2">
                            <span className={`px-2 py-0.5 rounded text-xs ${getNodeColor(node.type)}`}>
                              {node.type}
                            </span>
                          </td>
                          <td className="p-2 text-slate-400 text-xs">
                            {JSON.stringify(node.metadata).slice(0, 50)}...
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              
              {/* Edges Table */}
              <div>
                <h3 className="text-white font-medium mb-2">Edges ({lineage.edges.length})</h3>
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-800">
                        <th className="text-left p-2 text-slate-400">Source</th>
                        <th className="text-left p-2 text-slate-400">Operation</th>
                        <th className="text-left p-2 text-slate-400">Target</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lineage.edges.map((edge, i) => (
                        <tr key={i} className="border-t border-slate-700">
                          <td className="p-2 text-slate-300">{edge.source}</td>
                          <td className="p-2 text-indigo-400">{edge.operation}</td>
                          <td className="p-2 text-slate-300">{edge.target}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
        
        {/* Detail Panel */}
        {selectedNodeData && (
          <div className="w-72 bg-slate-800/50 border-l border-slate-700 p-4 overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-medium">Node Details</h3>
              <button 
                onClick={() => setSelectedNode(null)}
                className="text-slate-400 hover:text-white"
              >
                ×
              </button>
            </div>
            
            <div className="space-y-4">
              <div>
                <div className="text-slate-400 text-xs">Name</div>
                <div className="text-white">{selectedNodeData.name}</div>
              </div>
              
              <div>
                <div className="text-slate-400 text-xs">Type</div>
                <span className={`px-2 py-0.5 rounded text-sm ${getNodeColor(selectedNodeData.type)}`}>
                  {getNodeIcon(selectedNodeData.type)} {selectedNodeData.type}
                </span>
              </div>
              
              {selectedNodeData.timestamp && (
                <div>
                  <div className="text-slate-400 text-xs">Created</div>
                  <div className="text-slate-300 text-sm">
                    {new Date(selectedNodeData.timestamp).toLocaleString()}
                  </div>
                </div>
              )}
              
              <div>
                <div className="text-slate-400 text-xs mb-1">Metadata</div>
                <pre className="bg-slate-700 rounded p-2 text-xs text-slate-300 overflow-auto">
                  {JSON.stringify(selectedNodeData.metadata, null, 2)}
                </pre>
              </div>
              
              {incomingEdges.length > 0 && (
                <div>
                  <div className="text-slate-400 text-xs mb-1">Incoming ({incomingEdges.length})</div>
                  <div className="space-y-1">
                    {incomingEdges.map((edge, i) => (
                      <div key={i} className="text-xs bg-slate-700 rounded p-2">
                        <div className="text-slate-300">{edge.source}</div>
                        <div className="text-indigo-400">via {edge.operation}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {outgoingEdges.length > 0 && (
                <div>
                  <div className="text-slate-400 text-xs mb-1">Outgoing ({outgoingEdges.length})</div>
                  <div className="space-y-1">
                    {outgoingEdges.map((edge, i) => (
                      <div key={i} className="text-xs bg-slate-700 rounded p-2">
                        <div className="text-indigo-400">{edge.operation} →</div>
                        <div className="text-slate-300">{edge.target}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      
      {/* Footer */}
      <div className="px-6 py-3 bg-slate-800 border-t border-slate-700 flex items-center justify-between text-xs text-slate-400">
        <span>
          {lineage.nodes.length} nodes • {lineage.edges.length} edges
        </span>
        <span>
          Last updated: {new Date(lineage.updatedAt).toLocaleString()}
        </span>
      </div>
    </div>
  );
};

export default DataLineageViewer;
