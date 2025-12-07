/**
 * Knowledge Map Graph Visualization (Enterprise Edition)
 * 
 * Displays the knowledge graph with enterprise-level features:
 * - Asset Hierarchy View (Field → Platform → Well → Zone)
 * - Rich Relationship Types (CONTAINS, JOINS_ON, CORRELATES, etc.)
 * - Time Series Analysis Panel
 * - Data Lineage Trace
 * - Quality Dashboard
 * - Multiple visualization modes
 */

import React, { useEffect, useRef, useState, useMemo } from 'react';
import * as d3 from 'd3';
import { TableDef, Mapping } from '../types';
import { 
  enterpriseSchemaAnalyzer, 
  InputKnowledgeMap, 
  KnowledgeNode, 
  KnowledgeEdge,
  CorrelationInfo,
  TableKnowledgeMap
} from '../services/enterpriseSchemaAnalyzer';
import { TableMetadata, generateMetadata } from '../services/metadataService';
import {
  enterpriseKnowledgeGraphBuilder,
  EnhancedKnowledgeGraph,
  EnhancedGraphNode,
  EnhancedGraphEdge,
  RelationshipType,
  AssetType,
  TimeSeriesConfig
} from '../services/enterpriseKnowledgeGraph';
import { 
  Database, Columns, Link2, TrendingUp, Layers, Search, 
  ZoomIn, ZoomOut, Maximize2, Filter, Eye, EyeOff,
  Table, Hash, Calendar, Type, BarChart2, Target, GitBranch,
  Activity, AlertCircle, CheckCircle, Clock, Workflow, Network,
  TreePine, List, Grid3X3, Info, ChevronRight, ChevronDown
} from 'lucide-react';

interface KnowledgeMapGraphProps {
  sourceTables: TableDef[];
  sourceData: Record<string, any[][]>;
  targetSchemaId?: string;
  mappings?: Mapping[];  // User-confirmed mappings from MappingCanvas
  onEnhancedGraphReady?: (graph: EnhancedKnowledgeGraph) => void;  // Expose graph for mapping
}

// View modes for the graph
type ViewMode = 'graph' | 'hierarchy' | 'lineage' | 'quality';

// Relationship filter options
type RelationshipFilter = RelationshipType | 'ALL';

interface GraphNode extends d3.SimulationNodeDatum {
  id: string;
  name: string;
  type: 'table' | 'column' | 'correlation' | 'cluster' | 'asset';
  tableId?: string;
  dataType?: string;
  assetType?: AssetType;
  properties?: Record<string, any>;
  group: number;
  qualityScore?: number;
  isTimeSeries?: boolean;
  timeSeriesConfig?: TimeSeriesConfig;
}

interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
  source: string | GraphNode;
  target: string | GraphNode;
  type: 'contains' | 'correlates' | 'cluster' | RelationshipType;
  strength: number;
  label?: string;
  cardinality?: string;
}

export const KnowledgeMapGraph: React.FC<KnowledgeMapGraphProps> = ({
  sourceTables,
  sourceData,
  targetSchemaId,
  mappings = [],
  onEnhancedGraphReady
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  
  // Core state
  const [knowledgeMap, setKnowledgeMap] = useState<InputKnowledgeMap | null>(null);
  const [enhancedGraph, setEnhancedGraph] = useState<EnhancedKnowledgeGraph | null>(null);
  const [tableMetadata, setTableMetadata] = useState<TableMetadata[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  // UI state
  const [viewMode, setViewMode] = useState<ViewMode>('graph');
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [showCorrelations, setShowCorrelations] = useState(true);
  const [showColumns, setShowColumns] = useState(true);
  const [correlationThreshold, setCorrelationThreshold] = useState(0.3);
  const [searchQuery, setSearchQuery] = useState('');
  const [zoomLevel, setZoomLevel] = useState(1);
  const [relationshipFilter, setRelationshipFilter] = useState<RelationshipFilter>('ALL');
  const [showTimeSeries, setShowTimeSeries] = useState(true);
  const [expandedAssets, setExpandedAssets] = useState<Set<string>>(new Set(['root']));

  // Build knowledge map from source data
  useEffect(() => {
    if (sourceTables.length === 0) {
      setIsLoading(false);
      return;
    }

    const buildGraphs = async () => {
      setIsLoading(true);
      
      try {
        // Generate metadata for each table
        const metadata: TableMetadata[] = sourceTables.map(table => {
          const rows = sourceData[table.id] || [];
          const headers = table.columns.map(c => c.name);
          return generateMetadata(table.id, table.name, table.name, headers, rows);
        });

        // Store metadata for display
        setTableMetadata(metadata);
        
        // Log correlations for debugging
        metadata.forEach(m => {
          console.log(`Table ${m.tableName} correlations:`, m.correlations);
        });

        // Build basic knowledge map
        const map = enterpriseSchemaAnalyzer.buildInputKnowledgeMap(metadata);
        console.log('Knowledge map built:', map);
        setKnowledgeMap(map);
        
        // Build enhanced enterprise knowledge graph
        const metadataMap = new Map<string, TableMetadata>();
        metadata.forEach(m => metadataMap.set(m.tableId, m));
        
        const dataMap = new Map<string, Record<string, any>[]>();
        sourceTables.forEach(table => {
          const rows = sourceData[table.id] || [];
          const headers = table.columns.map(c => c.name);
          const records = rows.map(row => {
            const record: Record<string, any> = {};
            headers.forEach((h, i) => { record[h] = row[i]; });
            return record;
          });
          dataMap.set(table.id, records);
        });
        
        const enhanced = await enterpriseKnowledgeGraphBuilder.build(
          sourceTables,
          metadataMap,
          dataMap
        );
        console.log('Enhanced knowledge graph built:', enhanced);
        setEnhancedGraph(enhanced);
        
        // Expose enhanced graph to parent for mapping engine
        if (onEnhancedGraphReady) {
          onEnhancedGraphReady(enhanced);
        }
        
      } catch (error) {
        console.error('Error building knowledge graph:', error);
      }
      
      setIsLoading(false);
    };

    buildGraphs();
  }, [sourceTables, sourceData]);

  // Convert knowledge map to D3 graph data
  const graphData = useMemo(() => {
    if (!knowledgeMap) return { nodes: [], links: [] };

    const nodes: GraphNode[] = [];
    const links: GraphLink[] = [];
    const nodeMap = new Map<string, GraphNode>();

    // Add table nodes
    knowledgeMap.tables.forEach((table, tableIndex) => {
      const tableNode: GraphNode = {
        id: `table-${table.tableId}`,
        name: table.tableName,
        type: 'table',
        tableId: table.tableId,
        properties: {
          rowCount: table.statistics.rowCount,
          columnCount: table.statistics.columnCount,
          completeness: table.statistics.completenessScore
        },
        group: tableIndex
      };
      nodes.push(tableNode);
      nodeMap.set(tableNode.id, tableNode);

      // Add column nodes from knowledge graph
      if (showColumns) {
        table.graph.nodes.forEach(kNode => {
          if (kNode.type === 'column') {
            const colNode: GraphNode = {
              id: `col-${table.tableId}-${kNode.name}`,
              name: kNode.name,
              type: 'column',
              tableId: table.tableId,
              dataType: kNode.properties?.dataType || 'unknown',
              properties: kNode.properties,
              group: tableIndex
            };
            nodes.push(colNode);
            nodeMap.set(colNode.id, colNode);

            // Link column to table
            links.push({
              source: tableNode.id,
              target: colNode.id,
              type: 'contains',
              strength: 1
            });
          }
        });

        // Add edges from knowledge graph (semantic relationships)
        table.graph.edges.forEach(edge => {
          const sourceId = `col-${table.tableId}-${edge.source}`;
          const targetId = `col-${table.tableId}-${edge.target}`;
          
          if (nodeMap.has(sourceId) && nodeMap.has(targetId)) {
            links.push({
              source: sourceId,
              target: targetId,
              type: 'cluster',
              strength: edge.strength,
              label: edge.relationship
            });
          }
        });
      }
    });

    // Add correlation edges between columns
    console.log('[Graph] Global correlations:', knowledgeMap.globalCorrelations);
    console.log('[Graph] Show correlations:', showCorrelations, 'Filter:', relationshipFilter);
    
    if (showCorrelations || relationshipFilter === 'ALL' || relationshipFilter === 'CORRELATES') {
      let correlationLinksAdded = 0;
      knowledgeMap.globalCorrelations
        .filter(c => Math.abs(c.correlation) >= correlationThreshold)
        .forEach(corr => {
          // Find the column nodes
          let sourceId: string | null = null;
          let targetId: string | null = null;

          knowledgeMap.tables.forEach(table => {
            const tableId = table.tableId;
            if (corr.table1 === tableId || !corr.table1) {
              const potentialSource = `col-${tableId}-${corr.column1}`;
              if (nodeMap.has(potentialSource)) sourceId = potentialSource;
            }
            if (corr.table2 === tableId || !corr.table2) {
              const potentialTarget = `col-${tableId}-${corr.column2}`;
              if (nodeMap.has(potentialTarget)) targetId = potentialTarget;
            }
          });

          if (sourceId && targetId && sourceId !== targetId) {
            links.push({
              source: sourceId,
              target: targetId,
              type: 'CORRELATES',
              strength: Math.abs(corr.correlation),
              label: `${(corr.correlation * 100).toFixed(0)}%`
            });
            correlationLinksAdded++;
          }
        });
      console.log('[Graph] Correlation links added:', correlationLinksAdded);
    }

    // Add USER MAPPINGS as relationships (confirmed mappings from MappingCanvas)
    if (mappings && mappings.length > 0) {
      const confirmedMappings = mappings.filter(m => m.isConfirmed);
      
      confirmedMappings.forEach(mapping => {
        // Find source column node
        let sourceNodeId: string | null = null;
        let targetNodeId: string | null = null;
        
        // Find which table contains this source column
        for (const table of knowledgeMap.tables) {
          const sourceCol = sourceTables
            .find(t => t.id === table.tableId)
            ?.columns.find(c => c.id === mapping.sourceColumnId);
          
          if (sourceCol) {
            sourceNodeId = `col-${table.tableId}-${sourceCol.name}`;
            break;
          }
        }
        
        // For target, it could be from target schema or another source table
        for (const table of knowledgeMap.tables) {
          const targetCol = sourceTables
            .find(t => t.id === table.tableId)
            ?.columns.find(c => c.id === mapping.targetColumnId);
          
          if (targetCol) {
            targetNodeId = `col-${table.tableId}-${targetCol.name}`;
            break;
          }
        }
        
        // Only add if both nodes exist in our graph
        if (sourceNodeId && targetNodeId && nodeMap.has(sourceNodeId) && nodeMap.has(targetNodeId)) {
          links.push({
            source: sourceNodeId,
            target: targetNodeId,
            type: mapping.algorithm === 'USER' ? 'SAME_AS' : 'REFERENCES',
            strength: mapping.confidence,
            label: `${mapping.algorithm} (${(mapping.confidence * 100).toFixed(0)}%)`,
            cardinality: '1:1'
          });
        }
      });
    }

    // Add relationships from enhanced graph (JOINS_ON, SAME_AS, REFERENCES, HAS_CONCEPT, etc.)
    if (enhancedGraph) {
      // Build a comprehensive map from enhanced graph node IDs to visualization node IDs
      // Enhanced graph edges use col.id (e.g., "src_daily_production_0")
      // Our visualization uses "col-{tableId}-{columnName}"
      const enhancedToGraphIdMap = new Map<string, string>();
      
      // First, map source table column IDs to visualization IDs
      // This is the PRIMARY mapping since edges use col.id
      sourceTables.forEach(table => {
        table.columns.forEach(col => {
          const vizId = `col-${table.id}-${col.name}`;
          if (nodeMap.has(vizId)) {
            // Map both the column ID and the node ID format
            enhancedToGraphIdMap.set(col.id, vizId);
            // Also map node_{tableId}_{colName} format if used
            const nodeIdFormat = `node_${table.id}_${col.name}`;
            enhancedToGraphIdMap.set(nodeIdFormat, vizId);
          }
        });
      });
      
      // Then, iterate over enhanced graph nodes for additional mappings
      enhancedGraph.nodes.forEach((node) => {
        if (node.type === 'column' && node.parentId) {
          const vizId = `col-${node.parentId}-${node.name}`;
          if (nodeMap.has(vizId)) {
            enhancedToGraphIdMap.set(node.id, vizId);
          }
        } else if (node.type === 'concept') {
          // For concept nodes, create a visualization node if not exists
          if (!nodeMap.has(node.id)) {
            const conceptNode: GraphNode = {
              id: node.id,
              name: node.displayName || node.name,
              type: 'correlation', // Use 'correlation' type for concept nodes (purple)
              properties: { conceptFamily: node.ontologyClass },
              group: 99 // Special group for concepts
            };
            nodes.push(conceptNode);
            nodeMap.set(node.id, conceptNode);
          }
          enhancedToGraphIdMap.set(node.id, node.id);
        }
      });
      
      console.log('[Graph] Enhanced graph has', enhancedGraph.nodes.length, 'nodes,', enhancedGraph.edges.length, 'edges');
      console.log('[Graph] Node ID mapping size:', enhancedToGraphIdMap.size);
      console.log('[Graph] Sample mappings:', Array.from(enhancedToGraphIdMap.entries()).slice(0, 5));
      
      let addedEdgeCount = 0;
      let skippedNoMapping = 0;
      let skippedDuplicate = 0;
      const skippedEdgeExamples: string[] = [];
      
      enhancedGraph.edges.forEach(edge => {
        // Skip BELONGS_TO (already shown as hierarchy)
        if (edge.relationshipType === 'BELONGS_TO') return;
        
        // Map to our visualization node IDs
        let sourceGraphId = enhancedToGraphIdMap.get(edge.source);
        let targetGraphId = enhancedToGraphIdMap.get(edge.target);
        
        // If not found in map, check if it's a direct node ID (for concept nodes)
        if (!sourceGraphId && nodeMap.has(edge.source)) {
          sourceGraphId = edge.source;
        }
        if (!targetGraphId && nodeMap.has(edge.target)) {
          targetGraphId = edge.target;
        }
        
        if (!sourceGraphId || !targetGraphId) {
          skippedNoMapping++;
          if (skippedEdgeExamples.length < 3) {
            skippedEdgeExamples.push(`${edge.relationshipType}: ${edge.source} → ${edge.target}`);
          }
          return;
        }
        
        if (sourceGraphId === targetGraphId) return;
        
        // Avoid duplicate links
        const existingLink = links.find(l => {
          const sId = typeof l.source === 'string' ? l.source : l.source.id;
          const tId = typeof l.target === 'string' ? l.target : l.target.id;
          return (sId === sourceGraphId && tId === targetGraphId) || 
                 (sId === targetGraphId && tId === sourceGraphId);
        });
        
        if (existingLink) {
          skippedDuplicate++;
          return;
        }
        
        links.push({
          source: sourceGraphId,
          target: targetGraphId,
          type: edge.relationshipType,
          strength: edge.confidence,
          label: edge.label || edge.relationshipType,
          cardinality: edge.cardinality
        });
        addedEdgeCount++;
      });
      
      console.log('[Graph] Enhanced edges: added', addedEdgeCount, ', skipped (no mapping):', skippedNoMapping, ', skipped (duplicate):', skippedDuplicate);
      if (skippedEdgeExamples.length > 0) {
        console.log('[Graph] Skipped edge examples:', skippedEdgeExamples);
      }
    }

    // Apply relationship filter
    let filteredLinks = links;
    if (relationshipFilter !== 'ALL') {
      filteredLinks = links.filter(l => {
        // Always keep 'contains' links (table-column structure)
        if (l.type === 'contains') return true;
        // Filter by relationship type
        return l.type === relationshipFilter;
      });
    }

    // Filter by search query
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const matchingNodes = new Set<string>();
      
      nodes.forEach(node => {
        if (node.name.toLowerCase().includes(query)) {
          matchingNodes.add(node.id);
          // Also include parent table
          if (node.tableId) {
            matchingNodes.add(`table-${node.tableId}`);
          }
        }
      });

      return {
        nodes: nodes.filter(n => matchingNodes.has(n.id)),
        links: filteredLinks.filter(l => {
          const sourceId = typeof l.source === 'string' ? l.source : l.source.id;
          const targetId = typeof l.target === 'string' ? l.target : l.target.id;
          return matchingNodes.has(sourceId) && matchingNodes.has(targetId);
        })
      };
    }

    // Log final link breakdown by type
    const linksByType = filteredLinks.reduce((acc, l) => {
      acc[l.type] = (acc[l.type] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    console.log('[Graph] Final links by type:', linksByType);
    console.log('[Graph] Total nodes:', nodes.length, 'Total links:', filteredLinks.length);

    return { nodes, links: filteredLinks };
  }, [knowledgeMap, enhancedGraph, showCorrelations, showColumns, correlationThreshold, searchQuery, relationshipFilter, mappings, sourceTables]);

  // D3 visualization
  useEffect(() => {
    if (!svgRef.current || !containerRef.current || graphData.nodes.length === 0) return;

    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;

    // Clear previous
    d3.select(svgRef.current).selectAll("*").remove();

    const svg = d3.select(svgRef.current)
      .attr("viewBox", [0, 0, width, height])
      .style("font-family", "Inter, sans-serif");

    // Create container for zoom
    const g = svg.append("g").attr("class", "graph-container");

    // Zoom behavior
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on("zoom", (event) => {
        g.attr("transform", event.transform);
        setZoomLevel(event.transform.k);
      });

    svg.call(zoom);

    // Create nodes and links
    const nodes = graphData.nodes.map(d => ({ ...d }));
    const links = graphData.links.map(d => ({ ...d }));

    // Simulation
    const simulation = d3.forceSimulation(nodes as any)
      .force("link", d3.forceLink(links)
        .id((d: any) => d.id)
        .distance((d: any) => d.type === 'contains' ? 60 : 150)
        .strength((d: any) => d.type === 'contains' ? 1 : d.strength * 0.3))
      .force("charge", d3.forceManyBody()
        .strength((d: any) => d.type === 'table' ? -500 : -100))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collide", d3.forceCollide()
        .radius((d: any) => d.type === 'table' ? 50 : 20));

    // Arrow markers for different relationship types
    const defs = svg.append("defs");
    
    const relationshipColors: Record<string, string> = {
      'contains': '#475569',
      'correlates': '#10b981',
      'CORRELATES': '#10b981',
      'cluster': '#8b5cf6',
      'JOINS_ON': '#f59e0b',     // Amber for join keys
      'SAME_AS': '#3b82f6',      // Blue for same as / aliases
      'REFERENCES': '#ec4899',   // Pink for foreign key references
      'BELONGS_TO': '#6366f1',   // Indigo for hierarchy
      'CONTAINS': '#64748b',     // Slate for contains
      'DERIVED_FROM': '#14b8a6', // Teal for derived
      'TEMPORAL_LINK': '#a855f7',// Purple for time links
      'SPATIAL_LINK': '#22c55e', // Green for spatial links
      'HAS_CONCEPT': '#f472b6',  // Pink for concept links
      'SEMANTIC_SIMILAR': '#818cf8', // Light indigo for semantic similarity
    };
    
    Object.entries(relationshipColors).forEach(([type, color]) => {
      defs.append("marker")
        .attr("id", `arrow-${type}`)
        .attr("viewBox", "0 -5 10 10")
        .attr("refX", 20)
        .attr("refY", 0)
        .attr("markerWidth", 6)
        .attr("markerHeight", 6)
        .attr("orient", "auto")
        .append("path")
        .attr("fill", color)
        .attr("d", "M0,-5L10,0L0,5");
    });

    // Links with proper coloring for all relationship types
    const link = g.append("g")
      .selectAll("line")
      .data(links)
      .join("line")
      .attr("stroke", (d: any) => {
        return relationshipColors[d.type] || '#8b5cf6';
      })
      .attr("stroke-width", (d: any) => {
        if (d.type === 'contains') return 1;
        if (d.type === 'JOINS_ON') return 3;
        if (d.type === 'SAME_AS' || d.type === 'REFERENCES') return 2.5;
        return Math.max(1.5, (d.strength || 0.5) * 3);
      })
      .attr("stroke-opacity", (d: any) => d.type === 'contains' ? 0.3 : 0.7)
      .attr("stroke-dasharray", (d: any) => {
        if (d.type === 'CORRELATES' || d.type === 'correlates') return "5,3";
        if (d.type === 'SAME_AS') return "8,4";
        if (d.type === 'DERIVED_FROM') return "3,3";
        return "";
      })
      .attr("marker-end", (d: any) => {
        if (d.type !== 'contains' && d.type !== 'cluster') {
          return `url(#arrow-${d.type})`;
        }
        return "";
      });

    // Link labels (for correlations, mappings, and other relationships)
    const linkLabels = g.append("g")
      .selectAll("text")
      .data(links.filter((d: any) => d.type !== 'contains' && d.type !== 'cluster' && d.label))
      .join("text")
      .attr("font-size", 9)
      .attr("fill", (d: any) => {
        if (d.type === 'JOINS_ON') return '#fbbf24';
        if (d.type === 'SAME_AS') return '#60a5fa';
        if (d.type === 'REFERENCES') return '#f472b6';
        return '#94a3b8';
      })
      .attr("text-anchor", "middle")
      .attr("font-weight", (d: any) => d.type === 'JOINS_ON' || d.type === 'SAME_AS' ? 'bold' : 'normal')
      .text((d: any) => d.label || d.type);

    // Node groups
    const node = g.append("g")
      .selectAll("g")
      .data(nodes)
      .join("g")
      .attr("cursor", "pointer")
      .call(d3.drag<any, any>()
        .on("start", (event, d) => {
          if (!event.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on("drag", (event, d) => {
          d.fx = event.x;
          d.fy = event.y;
        })
        .on("end", (event, d) => {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        }))
      .on("click", (event, d) => {
        event.stopPropagation();
        setSelectedNode(d as GraphNode);
      });

    // Node shapes
    node.each(function(d: any) {
      const el = d3.select(this);
      
      if (d.type === 'table') {
        // Table nodes - larger rectangles
        el.append("rect")
          .attr("width", 100)
          .attr("height", 40)
          .attr("x", -50)
          .attr("y", -20)
          .attr("rx", 8)
          .attr("fill", `hsl(${d.group * 60}, 70%, 25%)`)
          .attr("stroke", `hsl(${d.group * 60}, 70%, 50%)`)
          .attr("stroke-width", 2);
        
        el.append("text")
          .attr("text-anchor", "middle")
          .attr("dy", 5)
          .attr("fill", "white")
          .attr("font-size", 12)
          .attr("font-weight", 600)
          .text(d.name.length > 15 ? d.name.slice(0, 12) + '...' : d.name);
      } else {
        // Column nodes - circles
        const colors: Record<string, string> = {
          'integer': '#3b82f6',
          'float': '#10b981',
          'string': '#f59e0b',
          'date': '#ec4899',
          'boolean': '#8b5cf6',
          'unknown': '#64748b'
        };
        
        el.append("circle")
          .attr("r", 12)
          .attr("fill", colors[d.dataType] || colors.unknown)
          .attr("stroke", "white")
          .attr("stroke-width", 1.5);
        
        el.append("text")
          .attr("text-anchor", "middle")
          .attr("dy", 25)
          .attr("fill", "#94a3b8")
          .attr("font-size", 9)
          .text(d.name.length > 12 ? d.name.slice(0, 10) + '..' : d.name);
      }
    });

    // Tick function
    simulation.on("tick", () => {
      link
        .attr("x1", (d: any) => d.source.x)
        .attr("y1", (d: any) => d.source.y)
        .attr("x2", (d: any) => d.target.x)
        .attr("y2", (d: any) => d.target.y);

      linkLabels
        .attr("x", (d: any) => (d.source.x + d.target.x) / 2)
        .attr("y", (d: any) => (d.source.y + d.target.y) / 2);

      node.attr("transform", (d: any) => `translate(${d.x},${d.y})`);
    });

    // Click on background to deselect
    svg.on("click", () => setSelectedNode(null));

    return () => {
      simulation.stop();
    };
  }, [graphData]);

  // Get data type icon
  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'integer': return <Hash size={12} />;
      case 'float': return <BarChart2 size={12} />;
      case 'string': return <Type size={12} />;
      case 'date': return <Calendar size={12} />;
      default: return <Columns size={12} />;
    }
  };

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-950">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-slate-400">Building Knowledge Map...</p>
        </div>
      </div>
    );
  }

  if (!knowledgeMap || sourceTables.length === 0) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-950">
        <div className="text-center">
          <Database size={48} className="text-slate-600 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-white mb-2">No Data Loaded</h3>
          <p className="text-slate-400">Upload CSV files to build the knowledge map</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-slate-950">
      {/* Header */}
      <div className="flex-none p-4 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-gradient-to-br from-purple-600/30 to-indigo-600/30 rounded-lg">
              <Layers className="text-purple-400" size={20} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Enterprise Knowledge Graph</h2>
              <p className="text-xs text-slate-500">
                {knowledgeMap.tables.length} tables • {graphData.nodes.filter(n => n.type === 'column').length} columns • 
                {graphData.links.filter(l => l.type === 'correlates').length} correlations
                {enhancedGraph && (
                  <> • {enhancedGraph.edges.length} relationships</>
                )}
              </p>
            </div>
          </div>

          {/* View Mode Tabs */}
          <div className="flex items-center gap-1 bg-slate-800 rounded-lg p-1">
            <button
              onClick={() => setViewMode('graph')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'graph'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Network size={14} />
              Graph
            </button>
            <button
              onClick={() => setViewMode('hierarchy')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'hierarchy'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <TreePine size={14} />
              Hierarchy
            </button>
            <button
              onClick={() => setViewMode('lineage')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'lineage'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <GitBranch size={14} />
              Lineage
            </button>
            <button
              onClick={() => setViewMode('quality')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                viewMode === 'quality'
                  ? 'bg-pink-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Activity size={14} />
              Quality
            </button>
          </div>

          {/* Domain Badge */}
          <div className="flex items-center gap-4">
            <div className="px-3 py-1.5 bg-indigo-900/50 rounded-lg border border-indigo-700/50">
              <span className="text-xs text-indigo-300">
                Domain: <span className="font-semibold">{knowledgeMap.detectedDomain}</span>
                <span className="text-indigo-500 ml-2">
                  ({(knowledgeMap.domainConfidence * 100).toFixed(0)}% confidence)
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Controls - Show different controls based on view mode */}
        <div className="flex items-center gap-4 mt-4">
          {/* Search */}
          <div className="relative flex-1 max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search columns..."
              className="w-full pl-9 pr-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Graph-specific filters */}
          {viewMode === 'graph' && (
            <>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowColumns(!showColumns)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    showColumns 
                      ? 'bg-blue-600/30 text-blue-300 border border-blue-600/50' 
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  {showColumns ? <Eye size={14} /> : <EyeOff size={14} />}
                  Columns
                </button>

                <button
                  onClick={() => setShowCorrelations(!showCorrelations)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    showCorrelations 
                      ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-600/50' 
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  <Link2 size={14} />
                  Correlations
                </button>

                <button
                  onClick={() => setShowTimeSeries(!showTimeSeries)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    showTimeSeries 
                      ? 'bg-pink-600/30 text-pink-300 border border-pink-600/50' 
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  <Activity size={14} />
                  Time Series
                </button>
              </div>

              {/* Correlation Threshold */}
              {showCorrelations && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">Min Correlation:</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.1"
                    value={correlationThreshold}
                    onChange={(e) => setCorrelationThreshold(parseFloat(e.target.value))}
                    className="w-20 accent-emerald-500"
                  />
                  <span className="text-xs text-emerald-400 w-10">
                    {(correlationThreshold * 100).toFixed(0)}%
                  </span>
                </div>
              )}
            </>
          )}

          {/* Relationship filter for graph view */}
          {viewMode === 'graph' && enhancedGraph && (
            <select
              value={relationshipFilter}
              onChange={(e) => setRelationshipFilter(e.target.value as RelationshipFilter)}
              className="px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-xs text-white"
            >
              <option value="ALL">All Relationships</option>
              <option value="CORRELATES">Correlations</option>
              <option value="JOINS_ON">Join Keys</option>
              <option value="SAME_AS">Same As</option>
              <option value="REFERENCES">References</option>
              <option value="HAS_CONCEPT">Has Concept</option>
              <option value="DERIVED_FROM">Derived From</option>
              <option value="BELONGS_TO">Hierarchy</option>
            </select>
          )}

          {/* Zoom indicator */}
          <div className="flex items-center gap-2 text-xs text-slate-500 ml-auto">
            <ZoomIn size={14} />
            <span>{(zoomLevel * 100).toFixed(0)}%</span>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex">
        {/* Left Panel - Hierarchy/Asset View (when in hierarchy mode) */}
        {viewMode === 'hierarchy' && enhancedGraph?.assetHierarchy && (
          <div className="w-72 border-r border-slate-800 bg-slate-900/50 overflow-y-auto p-4">
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <TreePine size={16} className="text-emerald-400" />
              Asset Hierarchy
            </h3>
            <AssetTreeView 
              hierarchy={enhancedGraph.assetHierarchy}
              expandedAssets={expandedAssets}
              onToggleExpand={(id) => {
                const newExpanded = new Set(expandedAssets);
                if (newExpanded.has(id)) {
                  newExpanded.delete(id);
                } else {
                  newExpanded.add(id);
                }
                setExpandedAssets(newExpanded);
              }}
              onSelectAsset={(asset) => {
                // Could navigate to related items
                console.log('Selected asset:', asset);
              }}
            />
          </div>
        )}

        {/* Left Panel - Lineage View */}
        {viewMode === 'lineage' && enhancedGraph?.lineage && (
          <div className="w-80 border-r border-slate-800 bg-slate-900/50 overflow-y-auto p-4">
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <GitBranch size={16} className="text-amber-400" />
              Data Lineage
            </h3>
            <LineageView lineage={enhancedGraph.lineage} />
          </div>
        )}

        {/* Left Panel - Quality Dashboard */}
        {viewMode === 'quality' && enhancedGraph && (
          <div className="w-80 border-r border-slate-800 bg-slate-900/50 overflow-y-auto p-4">
            <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
              <Activity size={16} className="text-pink-400" />
              Quality Dashboard
            </h3>
            <QualityDashboard 
              summary={enhancedGraph.qualitySummary}
              nodes={enhancedGraph.nodes}
              tableMetadata={tableMetadata}
            />
          </div>
        )}

        {/* Graph Container */}
        <div className="flex-1 relative" ref={containerRef}>
          <svg ref={svgRef} className="w-full h-full" />

          {/* Legend */}
          <div className="absolute bottom-4 left-4 bg-slate-900/90 backdrop-blur-sm rounded-lg border border-slate-700 p-3 max-h-[60vh] overflow-y-auto">
          <h4 className="text-xs font-semibold text-slate-400 mb-2">Legend</h4>
          <div className="space-y-1.5">
            {/* Node Types */}
            <div className="text-[10px] text-slate-500 uppercase tracking-wide mb-1">Nodes</div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-4 h-3 rounded bg-indigo-600" />
              <span className="text-slate-300">Table</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-3 h-3 rounded-full bg-blue-500" />
              <span className="text-slate-300">Integer Column</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-3 h-3 rounded-full bg-emerald-500" />
              <span className="text-slate-300">Float Column</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-3 h-3 rounded-full bg-amber-500" />
              <span className="text-slate-300">String Column</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-3 h-3 rounded-full bg-pink-500" />
              <span className="text-slate-300">Date Column</span>
            </div>

            {/* Relationship Types */}
            <div className="text-[10px] text-slate-500 uppercase tracking-wide mt-3 mb-1 pt-2 border-t border-slate-700">Relationships</div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-6 h-0.5 bg-emerald-500" style={{ borderStyle: 'dashed' } as React.CSSProperties} />
              <span className="text-slate-300">Correlation</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-6 h-1 bg-amber-500" />
              <span className="text-slate-300">Join Key</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-6 h-0.5 bg-blue-500" style={{ borderStyle: 'dashed' } as React.CSSProperties} />
              <span className="text-slate-300">Same As (Mapping)</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-6 h-0.5 bg-pink-400" />
              <span className="text-slate-300">Has Concept</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-6 h-0.5 bg-rose-500" />
              <span className="text-slate-300">Reference (FK)</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-6 h-0.5 bg-indigo-500" />
              <span className="text-slate-300">Hierarchy</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <div className="w-6 h-0.5 bg-teal-500" style={{ borderStyle: 'dashed' } as React.CSSProperties} />
              <span className="text-slate-300">Derived From</span>
            </div>

            {/* Mapping Stats */}
            {mappings && mappings.length > 0 && (
              <>
                <div className="text-[10px] text-slate-500 uppercase tracking-wide mt-3 mb-1 pt-2 border-t border-slate-700">Mappings</div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Total</span>
                  <span className="text-white font-semibold">{mappings.length}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Confirmed</span>
                  <span className="text-emerald-400 font-semibold">{mappings.filter(m => m.isConfirmed).length}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Selected Node Details */}
        {selectedNode && (
          <div className="absolute top-4 right-4 w-80 max-h-[80vh] bg-slate-900/95 backdrop-blur-sm rounded-xl border border-slate-700 shadow-xl overflow-hidden flex flex-col">
            <div className={`flex-none p-3 ${
              selectedNode.type === 'table' 
                ? 'bg-gradient-to-r from-indigo-900/50 to-purple-900/50' 
                : 'bg-gradient-to-r from-blue-900/50 to-cyan-900/50'
            }`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {selectedNode.type === 'table' ? (
                    <Table size={16} className="text-indigo-400" />
                  ) : (
                    getTypeIcon(selectedNode.dataType || 'unknown')
                  )}
                  <span className="text-white font-semibold">{selectedNode.name}</span>
                </div>
                <button
                  onClick={() => setSelectedNode(null)}
                  className="text-slate-400 hover:text-white text-lg"
                >
                  ×
                </button>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {selectedNode.type === 'table' ? 'Table' : `Column (${selectedNode.dataType})`}
              </p>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {/* Table Metadata */}
              {selectedNode.type === 'table' && (() => {
                const meta = tableMetadata.find(m => m.tableId === selectedNode.tableId);
                return (
                  <>
                    <div className="space-y-2">
                      <h5 className="text-xs font-semibold text-slate-400 uppercase">Statistics</h5>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="bg-slate-800 rounded-lg p-2">
                          <p className="text-[10px] text-slate-500">Rows</p>
                          <p className="text-sm font-semibold text-white">{meta?.rowCount?.toLocaleString() || 'N/A'}</p>
                        </div>
                        <div className="bg-slate-800 rounded-lg p-2">
                          <p className="text-[10px] text-slate-500">Columns</p>
                          <p className="text-sm font-semibold text-white">{meta?.columnCount || 'N/A'}</p>
                        </div>
                      </div>
                    </div>

                    {/* Correlations in this table */}
                    {meta?.correlations?.strongCorrelations && meta.correlations.strongCorrelations.length > 0 && (
                      <div className="space-y-2">
                        <h5 className="text-xs font-semibold text-emerald-400 uppercase">
                          Strong Correlations ({meta.correlations.strongCorrelations.length})
                        </h5>
                        <div className="space-y-1 max-h-32 overflow-y-auto">
                          {meta.correlations.strongCorrelations.map((c, i) => (
                            <div key={i} className="flex items-center justify-between text-xs bg-slate-800 rounded px-2 py-1">
                              <span className="text-slate-300 font-mono truncate max-w-[80px]">{c.col1}</span>
                              <span className="text-emerald-500">↔</span>
                              <span className="text-slate-300 font-mono truncate max-w-[80px]">{c.col2}</span>
                              <span className={c.correlation > 0 ? 'text-emerald-400' : 'text-red-400'}>
                                {(c.correlation * 100).toFixed(0)}%
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Full Correlation Matrix */}
                    {meta?.correlations?.matrix && meta.correlations.matrix.length > 0 && (
                      <div className="space-y-2">
                        <h5 className="text-xs font-semibold text-slate-400 uppercase">
                          Correlation Matrix ({meta.correlations.columns.length} numeric cols)
                        </h5>
                        <p className="text-[10px] text-slate-500">
                          Columns: {meta.correlations.columns.slice(0, 5).join(', ')}
                          {meta.correlations.columns.length > 5 ? ` +${meta.correlations.columns.length - 5} more` : ''}
                        </p>
                      </div>
                    )}

                    {/* Column List */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-semibold text-slate-400 uppercase">
                        Columns ({meta?.columns.length || 0})
                      </h5>
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {meta?.columns.slice(0, 20).map((col, i) => (
                          <div key={i} className="flex items-center justify-between text-xs bg-slate-800/50 rounded px-2 py-1">
                            <span className="text-slate-300 font-mono truncate max-w-[120px]">{col.columnName}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                              col.inferredType.primary === 'integer' ? 'bg-blue-900/50 text-blue-300' :
                              col.inferredType.primary === 'float' ? 'bg-emerald-900/50 text-emerald-300' :
                              col.inferredType.primary === 'date' ? 'bg-pink-900/50 text-pink-300' :
                              'bg-amber-900/50 text-amber-300'
                            }`}>
                              {col.inferredType.primary}
                            </span>
                          </div>
                        ))}
                        {(meta?.columns.length || 0) > 20 && (
                          <p className="text-[10px] text-slate-500 text-center">
                            +{(meta?.columns.length || 0) - 20} more columns
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Column Metadata */}
              {selectedNode.type === 'column' && (() => {
                const meta = tableMetadata.find(m => m.tableId === selectedNode.tableId);
                const colMeta = meta?.columns.find(c => c.columnName === selectedNode.name);
                
                if (!colMeta) {
                  return <p className="text-slate-500 text-xs">No metadata available</p>;
                }
                
                return (
                  <>
                    {/* Type Info */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-semibold text-slate-400 uppercase">Data Type</h5>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-1 rounded text-xs font-medium ${
                          colMeta.inferredType.primary === 'integer' ? 'bg-blue-900/50 text-blue-300' :
                          colMeta.inferredType.primary === 'float' ? 'bg-emerald-900/50 text-emerald-300' :
                          colMeta.inferredType.primary === 'date' ? 'bg-pink-900/50 text-pink-300' :
                          'bg-amber-900/50 text-amber-300'
                        }`}>
                          {colMeta.inferredType.primary}
                        </span>
                        <span className="text-xs text-slate-500">
                          {(colMeta.inferredType.confidence * 100).toFixed(0)}% confidence
                        </span>
                      </div>
                    </div>

                    {/* Quality Metrics */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-semibold text-slate-400 uppercase">Quality</h5>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="bg-slate-800 rounded-lg p-2">
                          <p className="text-[10px] text-slate-500">Completeness</p>
                          <p className={`text-sm font-semibold ${colMeta.quality.completeness > 0.9 ? 'text-emerald-400' : colMeta.quality.completeness > 0.7 ? 'text-amber-400' : 'text-red-400'}`}>
                            {(colMeta.quality.completeness * 100).toFixed(0)}%
                          </p>
                        </div>
                        <div className="bg-slate-800 rounded-lg p-2">
                          <p className="text-[10px] text-slate-500">Nulls</p>
                          <p className={`text-sm font-semibold ${colMeta.quality.nullPercentage < 5 ? 'text-emerald-400' : colMeta.quality.nullPercentage < 20 ? 'text-amber-400' : 'text-red-400'}`}>
                            {colMeta.quality.nullPercentage.toFixed(1)}%
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Statistics for numeric */}
                    {colMeta.statistics && (
                      <div className="space-y-2">
                        <h5 className="text-xs font-semibold text-slate-400 uppercase">Statistics</h5>
                        <div className="grid grid-cols-2 gap-1 text-xs">
                          <div className="flex justify-between bg-slate-800/50 rounded px-2 py-1">
                            <span className="text-slate-500">Min</span>
                            <span className="text-white font-mono">{colMeta.statistics.min.toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between bg-slate-800/50 rounded px-2 py-1">
                            <span className="text-slate-500">Max</span>
                            <span className="text-white font-mono">{colMeta.statistics.max.toLocaleString()}</span>
                          </div>
                          <div className="flex justify-between bg-slate-800/50 rounded px-2 py-1">
                            <span className="text-slate-500">Mean</span>
                            <span className="text-white font-mono">{colMeta.statistics.mean.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between bg-slate-800/50 rounded px-2 py-1">
                            <span className="text-slate-500">Std Dev</span>
                            <span className="text-white font-mono">{colMeta.statistics.std.toFixed(2)}</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Categorical Info */}
                    {colMeta.categorical && (
                      <div className="space-y-2">
                        <h5 className="text-xs font-semibold text-slate-400 uppercase">Categorical</h5>
                        <div className="text-xs">
                          <p className="text-slate-400">
                            <span className="text-white font-semibold">{colMeta.categorical.uniqueCount}</span> unique values
                            {colMeta.categorical.isHighCardinality && (
                              <span className="ml-2 text-amber-400">(High Cardinality)</span>
                            )}
                          </p>
                        </div>
                        {colMeta.categorical.topValues.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-[10px] text-slate-500">Top Values:</p>
                            {colMeta.categorical.topValues.slice(0, 5).map((v, i) => (
                              <div key={i} className="flex justify-between text-xs bg-slate-800/50 rounded px-2 py-0.5">
                                <span className="text-slate-300 truncate max-w-[140px]">{v.value || '(empty)'}</span>
                                <span className="text-slate-500">{v.percentage.toFixed(1)}%</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Patterns */}
                    {colMeta.patterns.length > 0 && (
                      <div className="space-y-2">
                        <h5 className="text-xs font-semibold text-slate-400 uppercase">Patterns</h5>
                        {colMeta.patterns.slice(0, 3).map((p, i) => (
                          <div key={i} className="text-xs bg-slate-800/50 rounded px-2 py-1">
                            <p className="text-cyan-400 font-mono">{p.pattern}</p>
                            <p className="text-slate-500">{p.matchPercentage.toFixed(0)}% match</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Semantic Type */}
                    {colMeta.semanticType && colMeta.semanticType.confidence > 0.5 && (
                      <div className="space-y-2">
                        <h5 className="text-xs font-semibold text-slate-400 uppercase">Semantic Type</h5>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-1 bg-purple-900/50 text-purple-300 rounded text-xs">
                            {colMeta.semanticType.type}
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {(colMeta.semanticType.confidence * 100).toFixed(0)}%
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Sample Values */}
                    {colMeta.sampleValues.length > 0 && (
                      <div className="space-y-2">
                        <h5 className="text-xs font-semibold text-slate-400 uppercase">Sample Values</h5>
                        <div className="flex flex-wrap gap-1">
                          {colMeta.sampleValues.slice(0, 5).map((v, i) => (
                            <span key={i} className="text-[10px] px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded font-mono">
                              {String(v).slice(0, 20)}{String(v).length > 20 ? '...' : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Correlations for this column */}
                    <div className="space-y-2">
                      <h5 className="text-xs font-semibold text-slate-400 uppercase">Correlations</h5>
                      <div className="space-y-1 max-h-32 overflow-y-auto">
                        {meta?.correlations?.strongCorrelations
                          .filter(c => c.col1 === selectedNode.name || c.col2 === selectedNode.name)
                          .map((c, i) => {
                            const otherCol = c.col1 === selectedNode.name ? c.col2 : c.col1;
                            return (
                              <div key={i} className="flex items-center justify-between text-xs bg-slate-800/50 rounded px-2 py-1">
                                <span className="text-slate-300 font-mono">{otherCol}</span>
                                <span className={c.correlation > 0 ? 'text-emerald-400' : 'text-red-400'}>
                                  {(c.correlation * 100).toFixed(0)}%
                                </span>
                              </div>
                            );
                          })}
                        {(!meta?.correlations?.strongCorrelations || 
                          meta.correlations.strongCorrelations.filter(c => c.col1 === selectedNode.name || c.col2 === selectedNode.name).length === 0) && (
                          <p className="text-slate-500 text-xs italic">No strong correlations (threshold: 50%)</p>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// HELPER COMPONENTS
// ============================================================================

/**
 * AssetTreeView - Hierarchical tree view of assets
 */
interface AssetTreeViewProps {
  hierarchy: EnhancedKnowledgeGraph['assetHierarchy'];
  expandedAssets: Set<string>;
  onToggleExpand: (id: string) => void;
  onSelectAsset: (asset: any) => void;
}

const AssetTreeView: React.FC<AssetTreeViewProps> = ({
  hierarchy,
  expandedAssets,
  onToggleExpand,
  onSelectAsset
}) => {
  if (!hierarchy) {
    return <p className="text-slate-500 text-xs">No hierarchy detected</p>;
  }

  const getAssetIcon = (type: AssetType) => {
    switch (type) {
      case 'company': return '🏢';
      case 'field': return '🏭';
      case 'platform': return '🛢️';
      case 'well': return '⛽';
      case 'wellbore': return '📍';
      case 'completion': return '🔧';
      case 'zone': return '📊';
      case 'sensor': return '📡';
      case 'reservoir': return '💧';
      default: return '📦';
    }
  };

  const getAssetColor = (type: AssetType) => {
    switch (type) {
      case 'company': return 'text-purple-400';
      case 'field': return 'text-emerald-400';
      case 'platform': return 'text-amber-400';
      case 'well': return 'text-blue-400';
      case 'wellbore': return 'text-cyan-400';
      case 'completion': return 'text-pink-400';
      case 'zone': return 'text-orange-400';
      case 'sensor': return 'text-indigo-400';
      case 'reservoir': return 'text-teal-400';
      default: return 'text-slate-400';
    }
  };

  const renderAssetNode = (asset: any, level: number = 0) => {
    const isExpanded = expandedAssets.has(asset.id);
    const hasChildren = asset.children && asset.children.length > 0;
    const indent = level * 12;

    return (
      <div key={asset.id}>
        <div
          className={`flex items-center gap-2 px-2 py-1.5 hover:bg-slate-800 rounded cursor-pointer group`}
          style={{ paddingLeft: `${indent + 8}px` }}
          onClick={() => {
            if (hasChildren) onToggleExpand(asset.id);
            onSelectAsset(asset);
          }}
        >
          {hasChildren ? (
            <button className="text-slate-500 hover:text-white transition-colors">
              {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
          ) : (
            <span className="w-3" />
          )}
          <span className="text-base">{getAssetIcon(asset.type)}</span>
          <span className={`text-xs font-medium ${getAssetColor(asset.type)}`}>
            {asset.name}
          </span>
          {asset.tables && asset.tables.length > 0 && (
            <span className="text-[10px] text-slate-600 ml-auto">
              {asset.tables.length} tables
            </span>
          )}
        </div>
        {hasChildren && isExpanded && (
          <div>
            {asset.children.map((child: any) => renderAssetNode(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-1">
      {/* Hierarchy Summary */}
      <div className="bg-slate-800/50 rounded-lg p-3 mb-3">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400">Total Assets</span>
          <span className="text-white font-semibold">{hierarchy.totalAssets}</span>
        </div>
        <div className="flex items-center justify-between text-xs mt-1">
          <span className="text-slate-400">Max Depth</span>
          <span className="text-white font-semibold">{hierarchy.maxDepth}</span>
        </div>
        {hierarchy.assetTypes && (
          <div className="flex flex-wrap gap-1 mt-2">
            {hierarchy.assetTypes.map(type => (
              <span
                key={type}
                className={`px-2 py-0.5 rounded text-[10px] bg-slate-700 ${getAssetColor(type)}`}
              >
                {type}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Tree */}
      <div className="space-y-0.5">
        {hierarchy.roots?.map(root => renderAssetNode(root, 0)) || (
          <p className="text-slate-500 text-xs">No root assets found</p>
        )}
      </div>
    </div>
  );
};

/**
 * LineageView - Data lineage visualization
 */
interface LineageViewProps {
  lineage: EnhancedKnowledgeGraph['lineage'];
}

const LineageView: React.FC<LineageViewProps> = ({ lineage }) => {
  if (!lineage || lineage.nodes.length === 0) {
    return (
      <div className="text-center py-8">
        <GitBranch size={32} className="text-slate-600 mx-auto mb-2" />
        <p className="text-slate-500 text-xs">No lineage data available</p>
      </div>
    );
  }

  const getNodeIcon = (type: string) => {
    switch (type) {
      case 'source': return <Database size={14} className="text-emerald-400" />;
      case 'transform': return <Workflow size={14} className="text-amber-400" />;
      case 'output': return <Target size={14} className="text-blue-400" />;
      default: return <Grid3X3 size={14} className="text-slate-400" />;
    }
  };

  const getNodeBg = (type: string) => {
    switch (type) {
      case 'source': return 'bg-emerald-900/30 border-emerald-700/50';
      case 'transform': return 'bg-amber-900/30 border-amber-700/50';
      case 'output': return 'bg-blue-900/30 border-blue-700/50';
      default: return 'bg-slate-800 border-slate-700';
    }
  };

  // Group nodes by type
  const sourceNodes = lineage.nodes.filter(n => n.type === 'source');
  const transformNodes = lineage.nodes.filter(n => n.type === 'transform');
  const outputNodes = lineage.nodes.filter(n => n.type === 'output');

  const renderNodeGroup = (title: string, nodes: any[], type: string) => (
    <div className="mb-4">
      <h4 className="text-xs font-semibold text-slate-400 uppercase mb-2 flex items-center gap-2">
        {getNodeIcon(type)}
        {title} ({nodes.length})
      </h4>
      <div className="space-y-2">
        {nodes.map(node => (
          <div
            key={node.id}
            className={`rounded-lg border p-2 ${getNodeBg(type)}`}
          >
            <div className="flex items-center gap-2">
              {getNodeIcon(type)}
              <span className="text-xs font-medium text-white truncate">
                {node.name}
              </span>
            </div>
            {node.description && (
              <p className="text-[10px] text-slate-500 mt-1 ml-5">
                {node.description}
              </p>
            )}
            {node.tables && node.tables.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2 ml-5">
                {node.tables.slice(0, 3).map((t: string) => (
                  <span key={t} className="px-1.5 py-0.5 bg-slate-800 rounded text-[10px] text-slate-400">
                    {t}
                  </span>
                ))}
                {node.tables.length > 3 && (
                  <span className="text-[10px] text-slate-500">+{node.tables.length - 3}</span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div>
      {/* Lineage Flow Diagram */}
      <div className="bg-slate-800/50 rounded-lg p-3 mb-4">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-1">
            <Database size={12} className="text-emerald-400" />
            <span>{sourceNodes.length} Sources</span>
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-1">
            <Workflow size={12} className="text-amber-400" />
            <span>{transformNodes.length} Transforms</span>
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-1">
            <Target size={12} className="text-blue-400" />
            <span>{outputNodes.length} Outputs</span>
          </div>
        </div>
      </div>

      {/* Node Groups */}
      {sourceNodes.length > 0 && renderNodeGroup('Sources', sourceNodes, 'source')}
      {transformNodes.length > 0 && renderNodeGroup('Transforms', transformNodes, 'transform')}
      {outputNodes.length > 0 && renderNodeGroup('Outputs', outputNodes, 'output')}

      {/* Lineage Edges */}
      {lineage.edges && lineage.edges.length > 0 && (
        <div className="mt-4">
          <h4 className="text-xs font-semibold text-slate-400 uppercase mb-2">
            Data Flows ({lineage.edges.length})
          </h4>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {lineage.edges.slice(0, 10).map((edge, i) => (
              <div key={i} className="flex items-center gap-2 text-xs bg-slate-800/50 rounded px-2 py-1">
                <span className="text-slate-400 truncate max-w-[80px]">{edge.from}</span>
                <span className="text-slate-600">→</span>
                <span className="text-white truncate max-w-[80px]">{edge.to}</span>
                {edge.transformDescription && (
                  <span className="text-amber-400 text-[10px] ml-auto truncate max-w-[60px]">
                    {edge.transformDescription}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * QualityDashboard - Data quality metrics and issues
 */
interface QualityDashboardProps {
  summary: EnhancedKnowledgeGraph['qualitySummary'];
  nodes: EnhancedGraphNode[];
  tableMetadata: TableMetadata[];
}

const QualityDashboard: React.FC<QualityDashboardProps> = ({ summary, nodes, tableMetadata }) => {
  if (!summary) {
    return (
      <div className="text-center py-8">
        <Activity size={32} className="text-slate-600 mx-auto mb-2" />
        <p className="text-slate-500 text-xs">No quality data available</p>
      </div>
    );
  }

  const getScoreColor = (score: number) => {
    if (score >= 0.9) return 'text-emerald-400';
    if (score >= 0.7) return 'text-amber-400';
    return 'text-red-400';
  };

  const getScoreBg = (score: number) => {
    if (score >= 0.9) return 'bg-emerald-600';
    if (score >= 0.7) return 'bg-amber-600';
    return 'bg-red-600';
  };

  // Find issues across tables
  const issues: { table: string; column: string; issue: string; severity: 'low' | 'medium' | 'high' }[] = [];
  
  tableMetadata.forEach(meta => {
    meta.columns.forEach(col => {
      if (col.quality.completeness < 0.5) {
        issues.push({
          table: meta.tableName,
          column: col.columnName,
          issue: `Very low completeness (${(col.quality.completeness * 100).toFixed(0)}%)`,
          severity: 'high'
        });
      } else if (col.quality.completeness < 0.8) {
        issues.push({
          table: meta.tableName,
          column: col.columnName,
          issue: `Low completeness (${(col.quality.completeness * 100).toFixed(0)}%)`,
          severity: 'medium'
        });
      }
      if (col.quality.nullPercentage > 30) {
        issues.push({
          table: meta.tableName,
          column: col.columnName,
          issue: `High null rate (${col.quality.nullPercentage.toFixed(1)}%)`,
          severity: 'high'
        });
      }
    });
  });

  return (
    <div className="space-y-4">
      {/* Overall Score */}
      <div className="bg-slate-800/50 rounded-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs text-slate-400">Overall Quality Score</span>
          <span className={`text-2xl font-bold ${getScoreColor(summary.overallScore)}`}>
            {(summary.overallScore * 100).toFixed(0)}%
          </span>
        </div>
        <div className="w-full bg-slate-700 rounded-full h-2">
          <div
            className={`h-full rounded-full ${getScoreBg(summary.overallScore)}`}
            style={{ width: `${summary.overallScore * 100}%` }}
          />
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-slate-800/50 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-1">
            <CheckCircle size={12} className="text-emerald-400" />
            <span className="text-[10px] text-slate-400 uppercase">Completeness</span>
          </div>
          <span className={`text-lg font-semibold ${getScoreColor(summary.completeness)}`}>
            {(summary.completeness * 100).toFixed(0)}%
          </span>
        </div>
        
        <div className="bg-slate-800/50 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-1">
            <Clock size={12} className="text-blue-400" />
            <span className="text-[10px] text-slate-400 uppercase">Freshness</span>
          </div>
          <span className={`text-lg font-semibold ${getScoreColor(summary.freshness)}`}>
            {(summary.freshness * 100).toFixed(0)}%
          </span>
        </div>

        <div className="bg-slate-800/50 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-1">
            <Target size={12} className="text-amber-400" />
            <span className="text-[10px] text-slate-400 uppercase">Accuracy</span>
          </div>
          <span className={`text-lg font-semibold ${getScoreColor(summary.accuracy || 0.85)}`}>
            {((summary.accuracy || 0.85) * 100).toFixed(0)}%
          </span>
        </div>

        <div className="bg-slate-800/50 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-1">
            <Link2 size={12} className="text-purple-400" />
            <span className="text-[10px] text-slate-400 uppercase">Consistency</span>
          </div>
          <span className={`text-lg font-semibold ${getScoreColor(summary.consistency || 0.9)}`}>
            {((summary.consistency || 0.9) * 100).toFixed(0)}%
          </span>
        </div>
      </div>

      {/* Issues List */}
      {issues.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-slate-400 uppercase mb-2 flex items-center gap-2">
            <AlertCircle size={12} className="text-red-400" />
            Issues ({issues.length})
          </h4>
          <div className="space-y-1 max-h-48 overflow-y-auto">
            {issues.slice(0, 15).map((issue, i) => (
              <div
                key={i}
                className={`flex items-start gap-2 text-xs rounded px-2 py-1.5 ${
                  issue.severity === 'high' ? 'bg-red-900/30 border border-red-700/50' :
                  issue.severity === 'medium' ? 'bg-amber-900/30 border border-amber-700/50' :
                  'bg-slate-800 border border-slate-700'
                }`}
              >
                <AlertCircle
                  size={12}
                  className={
                    issue.severity === 'high' ? 'text-red-400' :
                    issue.severity === 'medium' ? 'text-amber-400' :
                    'text-slate-400'
                  }
                />
                <div className="flex-1 min-w-0">
                  <p className="text-white truncate">
                    <span className="text-slate-400">{issue.table}.</span>
                    {issue.column}
                  </p>
                  <p className="text-slate-500 text-[10px]">{issue.issue}</p>
                </div>
              </div>
            ))}
            {issues.length > 15 && (
              <p className="text-[10px] text-slate-500 text-center py-1">
                +{issues.length - 15} more issues
              </p>
            )}
          </div>
        </div>
      )}

      {/* Table Quality Breakdown */}
      <div>
        <h4 className="text-xs font-semibold text-slate-400 uppercase mb-2">
          Quality by Table
        </h4>
        <div className="space-y-2">
          {tableMetadata.map(meta => {
            const avgCompleteness = meta.columns.reduce((sum, c) => sum + c.quality.completeness, 0) / meta.columns.length;
            return (
              <div key={meta.tableId} className="bg-slate-800/50 rounded-lg p-2">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs text-white truncate max-w-[150px]">{meta.tableName}</span>
                  <span className={`text-xs font-semibold ${getScoreColor(avgCompleteness)}`}>
                    {(avgCompleteness * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="w-full bg-slate-700 rounded-full h-1">
                  <div
                    className={`h-full rounded-full ${getScoreBg(avgCompleteness)}`}
                    style={{ width: `${avgCompleteness * 100}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default KnowledgeMapGraph;
