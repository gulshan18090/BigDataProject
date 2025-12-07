
import React, { useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { GraphData, GraphNode } from '../types';
import { Layers, Key, Search, X, Zap, Link as LinkIcon, GitCommit, FileText } from 'lucide-react';
import { findSimilarConcepts } from '../services/graphService';

interface GraphExplorerProps {
  data: GraphData;
  onLinkNodes: (sourceId: string, targetId: string) => void;
}

export const GraphExplorer: React.FC<GraphExplorerProps> = ({ data, onLinkNodes }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [ragMatches, setRagMatches] = useState<{ concept: GraphNode, score: number }[]>([]);
  const [connectedFiles, setConnectedFiles] = useState<string[]>([]);

  useEffect(() => {
    if (!svgRef.current || !containerRef.current || data.nodes.length === 0) return;

    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;

    // Clear previous
    d3.select(svgRef.current).selectAll("*").remove();

    const svg = d3.select(svgRef.current)
      .attr("viewBox", [0, 0, width, height])
      .style("font-family", "sans-serif");

    // --- CRITICAL FIX: Create a Container Group for Zooming ---
    // We apply the zoom transform to THIS group, not the individual elements.
    const g = svg.append("g").attr("class", "graph-container");

    // Simulation
    const nodes = data.nodes.map(d => ({...d}));
    const links = data.links.map(d => ({...d}));

    const simulation = d3.forceSimulation(nodes as any)
      .force("link", d3.forceLink(links).id((d: any) => d.id).distance(100))
      .force("charge", d3.forceManyBody().strength(-300))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collide", d3.forceCollide().radius(30));

    // Arrow Marker
    svg.append("defs").selectAll("marker")
      .data(["end"])
      .enter().append("marker")
      .attr("id", "arrow")
      .attr("viewBox", "0 -5 10 10")
      .attr("refX", 25)
      .attr("refY", 0)
      .attr("markerWidth", 6)
      .attr("markerHeight", 6)
      .attr("orient", "auto")
      .append("path")
      .attr("fill", "#64748b")
      .attr("d", "M0,-5L10,0L0,5");

    // Link Group (Appended to 'g', not 'svg')
    const link = g.append("g")
      .attr("stroke-opacity", 0.6)
      .selectAll("line")
      .data(links)
      .join("line")
      .attr("stroke", (d: any) => {
          if (d.type === 'HAS_ENTITY_KEY') return '#d946ef';
          if (d.type === 'MAPS_TO') return '#fbbf24';
          if (d.type === 'HAS_ENTITY') return '#ef4444'; 
          return '#475569';
      })
      .attr("stroke-width", (d: any) => d.type === 'MAPS_TO' ? 2 : 1.5)
      .attr("stroke-dasharray", (d: any) => d.type === 'HAS_ENTITY_KEY' ? "4,2" : "")
      .attr("opacity", (d: any) => d.type === 'HAS_ENTITY' ? 0.4 : 1)
      .attr("marker-end", (d: any) => d.type === 'MAPS_TO' ? "url(#arrow)" : "")
      .attr("vector-effect", "non-scaling-stroke"); // CRITICAL: Prevents thickening on zoom

    // Node Group (Appended to 'g', not 'svg')
    const node = g.append("g")
      .attr("stroke", "#fff")
      .attr("stroke-width", 1.5)
      .selectAll("g")
      .data(nodes)
      .join("g")
      .attr("cursor", "pointer")
      .call(drag(simulation))
      .on("click", (event, d) => {
          event.stopPropagation();
          handleNodeClick(d as GraphNode);
      });

    // Node Circles
    node.append("circle")
      .attr("r", (d: any) => d.group === 'FILE' ? 20 : d.group === 'CONCEPT' ? 16 : d.group === 'ENTITY' ? 10 : 8)
      .attr("fill", (d: any) => {
          if (d.group === 'FILE') return '#3b82f6';
          if (d.group === 'CONCEPT') return '#fbbf24';
          if (d.group === 'ENTITY') return '#ef4444'; 
          return d.embedding ? '#10b981' : '#059669'; 
      })
      .attr("stroke", (d: any) => d.group === 'CONCEPT' ? '#d97706' : d.group === 'ENTITY' ? '#991b1b' : '#fff');

    // Labels
    node.append("text")
      .attr("x", (d: any) => d.group === 'ENTITY' ? 12 : 22)
      .attr("y", 5)
      .text((d: any) => d.label)
      .clone(true).lower()
      .attr("fill", "none")
      .attr("stroke", "#0f172a")
      .attr("stroke-width", 3);

    node.append("text")
      .attr("x", (d: any) => d.group === 'ENTITY' ? 12 : 22)
      .attr("y", 5)
      .text((d: any) => d.label)
      .attr("fill", "#e2e8f0")
      .style("font-size", (d: any) => d.group === 'ENTITY' ? "9px" : "10px")
      .style("font-weight", "bold");

    // Simulation Update
    simulation.on("tick", () => {
      link
        .attr("x1", (d: any) => d.source.x)
        .attr("y1", (d: any) => d.source.y)
        .attr("x2", (d: any) => d.target.x)
        .attr("y2", (d: any) => d.target.y);

      // We translate the groups inside the container
      node
        .attr("transform", (d: any) => `translate(${d.x},${d.y})`);
    });

    // --- Zoom Logic ---
    const zoom = d3.zoom()
        .scaleExtent([0.1, 4])
        .on("zoom", (event) => {
            // Apply transform ONLY to the container group 'g'
            g.attr("transform", event.transform);
        });

    svg.call(zoom as any);

    return () => {
      simulation.stop();
    };
  }, [data]);

  const handleNodeClick = (node: GraphNode) => {
      setSelectedNode(node);
      if (node.group === 'COLUMN') {
          const matches = findSimilarConcepts(data, node.id);
          setRagMatches(matches);
          setConnectedFiles([]);
      } 
      else if (node.group === 'ENTITY') {
          const fileNodes = data.links
            .filter(l => 
                (typeof l.target === 'string' ? l.target === node.id : (l.target as any).id === node.id)
            )
            .map(l => {
                 const sourceId = typeof l.source === 'string' ? l.source : (l.source as any).id;
                 const fileNode = data.nodes.find(n => n.id === sourceId);
                 return fileNode?.label;
            })
            .filter(Boolean) as string[];
            
          setConnectedFiles(fileNodes);
          setRagMatches([]);
      }
      else {
          setRagMatches([]);
          setConnectedFiles([]);
      }
  };

  const handleLinkClick = (targetNodeId: string) => {
      if (selectedNode) {
          onLinkNodes(selectedNode.id, targetNodeId);
          alert(`Linked ${selectedNode.label} to target via Graph.`);
      }
  };

  const drag = (simulation: any) => {
    function dragstarted(event: any) {
      if (!event.active) simulation.alphaTarget(0.3).restart();
      event.subject.fx = event.subject.x;
      event.subject.fy = event.subject.y;
    }
    
    function dragged(event: any) {
      event.subject.fx = event.x;
      event.subject.fy = event.y;
    }
    
    function dragended(event: any) {
      if (!event.active) simulation.alphaTarget(0);
      event.subject.fx = null;
      event.subject.fy = null;
    }
    
    return d3.drag()
      .on("start", dragstarted)
      .on("drag", dragged)
      .on("end", dragended) as any;
  };

  return (
    <div className="h-full flex flex-col bg-slate-950 relative overflow-hidden" onClick={() => setSelectedNode(null)}>
        {/* Legend Panel */}
        <div className="absolute top-4 left-4 z-10 flex flex-col gap-2 pointer-events-none">
            <div className="bg-slate-900/80 backdrop-blur border border-slate-700 p-3 rounded-lg shadow-xl pointer-events-auto min-w-[200px]">
                <h3 className="text-xs font-bold text-white uppercase tracking-widest mb-2 flex items-center gap-2">
                    <Layers size={14} /> Semantic Hub
                </h3>
                <div className="space-y-2">
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-blue-500"></div>
                        <span className="text-xs text-slate-300">Source Files</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-emerald-500"></div>
                        <span className="text-xs text-slate-300">Raw Columns (Vectorized)</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-amber-400 border border-amber-600"></div>
                        <span className="text-xs text-slate-300 font-bold">Gold Concepts</span>
                    </div>
                    <div className="flex items-center gap-2 mt-2 pt-2 border-t border-slate-700">
                        <div className="w-6 h-0.5 border-t border-dashed border-purple-500"></div>
                        <span className="text-xs text-purple-400 flex items-center gap-1"><Key size={10}/> PK Metadata</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <div className="w-3 h-3 rounded-full bg-red-500 border border-red-800"></div>
                        <span className="text-xs text-red-400 font-bold flex items-center gap-1"><GitCommit size={10}/> Entity (Row Data)</span>
                    </div>
                </div>
            </div>
        </div>

        {/* RAG Inspector Panel */}
        {selectedNode && (
            <div className="absolute top-4 right-4 z-20 w-80 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl overflow-hidden animate-in slide-in-from-right-10 duration-200" onClick={e => e.stopPropagation()}>
                <div className="p-4 border-b border-slate-800 flex justify-between items-start bg-slate-800/50">
                    <div>
                        <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                            Node Inspector
                        </div>
                        <h3 className="text-lg font-bold text-white leading-tight">{selectedNode.label}</h3>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full mt-2 inline-block ${selectedNode.group === 'FILE' ? 'bg-blue-900/50 text-blue-400' : selectedNode.group === 'CONCEPT' ? 'bg-amber-900/50 text-amber-400' : selectedNode.group === 'ENTITY' ? 'bg-red-900/50 text-red-400' : 'bg-emerald-900/50 text-emerald-400'}`}>
                            {selectedNode.group}
                        </span>
                    </div>
                    <button onClick={() => setSelectedNode(null)} className="text-slate-500 hover:text-white"><X size={16} /></button>
                </div>
                
                <div className="p-4 max-h-[60vh] overflow-y-auto">
                    {selectedNode.properties && (
                        <div className="mb-4 space-y-2">
                            {Object.entries(selectedNode.properties).map(([k, v]) => (
                                <div key={k} className="flex justify-between text-xs border-b border-slate-800/50 pb-1">
                                    <span className="text-slate-500 capitalize">{k}:</span>
                                    <span className="text-slate-300 truncate max-w-[150px]">{String(v)}</span>
                                </div>
                            ))}
                        </div>
                    )}

                    {selectedNode.group === 'ENTITY' && (
                        <div>
                            <div className="flex items-center gap-2 mb-3 text-red-400">
                                <FileText size={14} />
                                <span className="text-xs font-bold uppercase tracking-wide">Data Source Overlap</span>
                            </div>
                            <div className="space-y-2">
                                {connectedFiles.length > 0 ? (
                                    connectedFiles.map((file, i) => (
                                        <div key={i} className="bg-slate-950 p-2 rounded border border-slate-800 flex items-center gap-2 text-xs text-slate-300">
                                             <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                                             {file}
                                        </div>
                                    ))
                                ) : (
                                    <div className="text-xs text-slate-500 italic">Orphaned entity.</div>
                                )}
                            </div>
                        </div>
                    )}

                    {selectedNode.group === 'COLUMN' && (
                        <div>
                            <div className="flex items-center gap-2 mb-3 text-emerald-400">
                                <Search size={14} />
                                <span className="text-xs font-bold uppercase tracking-wide">Semantic Neighbors (RAG)</span>
                            </div>
                            
                            {selectedNode.embedding ? (
                                <div className="space-y-2">
                                    {ragMatches.length > 0 ? (
                                        ragMatches.map((match, i) => (
                                            <div key={i} className="bg-slate-950 p-2 rounded border border-slate-800 flex items-center justify-between group hover:border-emerald-500/50 transition-colors">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-1.5 h-1.5 rounded-full bg-amber-400"></div>
                                                    <span className="text-xs text-slate-200 font-medium">{match.concept.label}</span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <span className={`text-[10px] font-mono font-bold ${match.score > 0.92 ? 'text-emerald-400' : 'text-slate-500'}`}>
                                                        {(match.score * 100).toFixed(1)}%
                                                    </span>
                                                    <button 
                                                        onClick={() => handleLinkClick(match.concept.id)}
                                                        className="text-slate-500 hover:text-blue-400 p-1 hover:bg-slate-800 rounded transition-colors"
                                                        title="Create Mapping Link"
                                                    >
                                                        <LinkIcon size={14} />
                                                    </button>
                                                </div>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="text-xs text-slate-500 italic p-2">No semantic matches found nearby.</div>
                                    )}
                                </div>
                            ) : (
                                <div className="text-xs text-slate-500 bg-slate-950 p-3 rounded border border-slate-800 flex items-center gap-2">
                                    <Zap size={12} /> Vector embedding not available for this node.
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        )}

        <div ref={containerRef} className="flex-1 overflow-hidden cursor-move bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-black">
            <svg ref={svgRef} className="w-full h-full"></svg>
        </div>
    </div>
  );
};
