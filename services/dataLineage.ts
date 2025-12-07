/**
 * Data Lineage Service
 * Tracks data transformations and source-to-target mapping
 */

export interface LineageNode {
  id: string;
  name: string;
  type: 'source' | 'transform' | 'join' | 'output' | 'column';
  metadata: Record<string, any>;
  timestamp?: string;
}

export interface LineageEdge {
  source: string;
  target: string;
  operation: string;
  metadata?: Record<string, any>;
}

export interface DataLineage {
  nodes: LineageNode[];
  edges: LineageEdge[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ColumnLineage {
  targetColumn: string;
  sourceColumns: {
    column: string;
    table: string;
    transformation?: string;
  }[];
  transformationChain: string[];
}

export interface LineageImpactAnalysis {
  affectedDownstream: string[];
  affectedUpstream: string[];
  impactLevel: 'low' | 'medium' | 'high';
  details: string[];
}

export class DataLineageService {
  private lineage: DataLineage;
  private history: DataLineage[] = [];
  private maxHistorySize = 50;
  
  constructor() {
    this.lineage = {
      nodes: [],
      edges: [],
      version: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }
  
  /**
   * Initialize lineage from sources
   */
  initializeFromSources(sources: { name: string; columns: string[] }[]): void {
    this.saveHistory();
    
    // Add source nodes
    sources.forEach(source => {
      this.addNode({
        id: `source_${source.name}`,
        name: source.name,
        type: 'source',
        metadata: {
          columns: source.columns,
          rowCount: 0
        }
      });
      
      // Add column nodes for each source
      source.columns.forEach(col => {
        this.addNode({
          id: `col_${source.name}_${col}`,
          name: col,
          type: 'column',
          metadata: {
            sourceTable: source.name
          }
        });
        
        // Edge from source to column
        this.addEdge({
          source: `source_${source.name}`,
          target: `col_${source.name}_${col}`,
          operation: 'contains'
        });
      });
    });
    
    this.updateTimestamp();
  }
  
  /**
   * Track a join operation
   */
  trackJoin(
    leftTable: string,
    rightTable: string,
    joinConditions: { leftColumn: string; rightColumn: string }[],
    outputName: string
  ): void {
    this.saveHistory();
    
    const joinNodeId = `join_${leftTable}_${rightTable}_${Date.now()}`;
    
    // Add join node
    this.addNode({
      id: joinNodeId,
      name: `Join: ${leftTable} ⋈ ${rightTable}`,
      type: 'join',
      metadata: {
        leftTable,
        rightTable,
        conditions: joinConditions,
        joinType: 'LEFT'
      },
      timestamp: new Date().toISOString()
    });
    
    // Add edges from source tables to join
    this.addEdge({
      source: `source_${leftTable}`,
      target: joinNodeId,
      operation: 'left_input'
    });
    
    this.addEdge({
      source: `source_${rightTable}`,
      target: joinNodeId,
      operation: 'right_input'
    });
    
    // Add output node
    const outputNodeId = `output_${outputName}`;
    this.addNode({
      id: outputNodeId,
      name: outputName,
      type: 'output',
      metadata: {
        sourceJoin: joinNodeId
      }
    });
    
    this.addEdge({
      source: joinNodeId,
      target: outputNodeId,
      operation: 'produces'
    });
    
    // Track column lineage through join
    joinConditions.forEach(cond => {
      this.addEdge({
        source: `col_${leftTable}_${cond.leftColumn}`,
        target: joinNodeId,
        operation: 'join_key'
      });
      
      this.addEdge({
        source: `col_${rightTable}_${cond.rightColumn}`,
        target: joinNodeId,
        operation: 'join_key'
      });
    });
    
    this.updateTimestamp();
  }
  
  /**
   * Track a transformation
   */
  trackTransformation(
    sourceColumn: string,
    sourceTable: string,
    targetColumn: string,
    transformationType: string,
    expression?: string
  ): void {
    this.saveHistory();
    
    const transformNodeId = `transform_${targetColumn}_${Date.now()}`;
    
    // Add transform node
    this.addNode({
      id: transformNodeId,
      name: `${transformationType}: ${targetColumn}`,
      type: 'transform',
      metadata: {
        transformationType,
        expression,
        sourceColumn,
        targetColumn
      },
      timestamp: new Date().toISOString()
    });
    
    // Add edge from source column to transform
    this.addEdge({
      source: `col_${sourceTable}_${sourceColumn}`,
      target: transformNodeId,
      operation: transformationType,
      metadata: { expression }
    });
    
    // Add target column node if new
    const targetColId = `col_output_${targetColumn}`;
    if (!this.lineage.nodes.find(n => n.id === targetColId)) {
      this.addNode({
        id: targetColId,
        name: targetColumn,
        type: 'column',
        metadata: {
          derived: true,
          sourceTransform: transformNodeId
        }
      });
    }
    
    // Edge from transform to target column
    this.addEdge({
      source: transformNodeId,
      target: targetColId,
      operation: 'produces'
    });
    
    this.updateTimestamp();
  }
  
  /**
   * Get column-level lineage
   */
  getColumnLineage(columnName: string): ColumnLineage {
    const sourceColumns: ColumnLineage['sourceColumns'] = [];
    const transformationChain: string[] = [];
    
    // Find all paths to source columns
    const visited = new Set<string>();
    const queue: { nodeId: string; path: string[] }[] = [];
    
    // Find column node
    const targetColNode = this.lineage.nodes.find(
      n => n.type === 'column' && n.name === columnName
    );
    
    if (targetColNode) {
      queue.push({ nodeId: targetColNode.id, path: [] });
    }
    
    while (queue.length > 0) {
      const { nodeId, path } = queue.shift()!;
      
      if (visited.has(nodeId)) continue;
      visited.add(nodeId);
      
      // Find incoming edges
      const incomingEdges = this.lineage.edges.filter(e => e.target === nodeId);
      
      for (const edge of incomingEdges) {
        const sourceNode = this.lineage.nodes.find(n => n.id === edge.source);
        
        if (sourceNode) {
          if (sourceNode.type === 'column' && sourceNode.metadata?.sourceTable) {
            // Found a source column
            sourceColumns.push({
              column: sourceNode.name,
              table: sourceNode.metadata.sourceTable,
              transformation: path.length > 0 ? path.join(' → ') : undefined
            });
          } else if (sourceNode.type === 'transform') {
            // Continue tracing through transform
            queue.push({
              nodeId: sourceNode.id,
              path: [...path, sourceNode.metadata?.transformationType || 'transform']
            });
            
            if (sourceNode.metadata?.transformationType) {
              transformationChain.unshift(sourceNode.metadata.transformationType);
            }
          } else {
            queue.push({ nodeId: sourceNode.id, path });
          }
        }
      }
    }
    
    return {
      targetColumn: columnName,
      sourceColumns,
      transformationChain
    };
  }
  
  /**
   * Analyze impact of changing a column
   */
  analyzeImpact(nodeId: string): LineageImpactAnalysis {
    const affectedDownstream: string[] = [];
    const affectedUpstream: string[] = [];
    const details: string[] = [];
    
    // Find downstream nodes (what depends on this)
    const visitedDown = new Set<string>();
    const queueDown = [nodeId];
    
    while (queueDown.length > 0) {
      const currentId = queueDown.shift()!;
      if (visitedDown.has(currentId)) continue;
      visitedDown.add(currentId);
      
      const outgoingEdges = this.lineage.edges.filter(e => e.source === currentId);
      for (const edge of outgoingEdges) {
        const targetNode = this.lineage.nodes.find(n => n.id === edge.target);
        if (targetNode && targetNode.id !== nodeId) {
          affectedDownstream.push(targetNode.name);
          queueDown.push(targetNode.id);
        }
      }
    }
    
    // Find upstream nodes (what this depends on)
    const visitedUp = new Set<string>();
    const queueUp = [nodeId];
    
    while (queueUp.length > 0) {
      const currentId = queueUp.shift()!;
      if (visitedUp.has(currentId)) continue;
      visitedUp.add(currentId);
      
      const incomingEdges = this.lineage.edges.filter(e => e.target === currentId);
      for (const edge of incomingEdges) {
        const sourceNode = this.lineage.nodes.find(n => n.id === edge.source);
        if (sourceNode && sourceNode.id !== nodeId) {
          affectedUpstream.push(sourceNode.name);
          queueUp.push(sourceNode.id);
        }
      }
    }
    
    // Determine impact level
    let impactLevel: 'low' | 'medium' | 'high' = 'low';
    if (affectedDownstream.length > 10) {
      impactLevel = 'high';
      details.push(`This change affects ${affectedDownstream.length} downstream elements`);
    } else if (affectedDownstream.length > 3) {
      impactLevel = 'medium';
      details.push(`This change affects ${affectedDownstream.length} downstream elements`);
    }
    
    // Check for critical paths
    const criticalNodes = affectedDownstream.filter(name => 
      name.toLowerCase().includes('output') || 
      name.toLowerCase().includes('final')
    );
    if (criticalNodes.length > 0) {
      impactLevel = 'high';
      details.push(`Critical outputs affected: ${criticalNodes.join(', ')}`);
    }
    
    return {
      affectedDownstream: [...new Set(affectedDownstream)],
      affectedUpstream: [...new Set(affectedUpstream)],
      impactLevel,
      details
    };
  }
  
  /**
   * Get full lineage graph
   */
  getLineage(): DataLineage {
    return { ...this.lineage };
  }
  
  /**
   * Export lineage to visualization format
   */
  exportForVisualization(): {
    nodes: { id: string; label: string; group: string; metadata: any }[];
    edges: { from: string; to: string; label: string; arrows: string }[];
  } {
    return {
      nodes: this.lineage.nodes.map(n => ({
        id: n.id,
        label: n.name,
        group: n.type,
        metadata: n.metadata
      })),
      edges: this.lineage.edges.map(e => ({
        from: e.source,
        to: e.target,
        label: e.operation,
        arrows: 'to'
      }))
    };
  }
  
  /**
   * Export lineage to Mermaid diagram
   */
  exportToMermaid(): string {
    const lines: string[] = ['graph LR'];
    
    // Add nodes with styling
    for (const node of this.lineage.nodes) {
      let shape = '';
      switch (node.type) {
        case 'source':
          shape = `[(${node.name})]`;
          break;
        case 'transform':
          shape = `{{${node.name}}}`;
          break;
        case 'join':
          shape = `{${node.name}}`;
          break;
        case 'output':
          shape = `[[${node.name}]]`;
          break;
        case 'column':
          shape = `(${node.name})`;
          break;
        default:
          shape = `[${node.name}]`;
      }
      lines.push(`    ${this.sanitizeId(node.id)}${shape}`);
    }
    
    // Add edges
    for (const edge of this.lineage.edges) {
      lines.push(`    ${this.sanitizeId(edge.source)} -->|${edge.operation}| ${this.sanitizeId(edge.target)}`);
    }
    
    // Add styling
    lines.push('');
    lines.push('    classDef source fill:#e1f5fe,stroke:#01579b');
    lines.push('    classDef transform fill:#fff3e0,stroke:#e65100');
    lines.push('    classDef join fill:#f3e5f5,stroke:#7b1fa2');
    lines.push('    classDef output fill:#e8f5e9,stroke:#2e7d32');
    
    return lines.join('\n');
  }
  
  /**
   * Undo last operation
   */
  undo(): boolean {
    if (this.history.length === 0) return false;
    
    const previous = this.history.pop()!;
    this.lineage = previous;
    return true;
  }
  
  /**
   * Clear all lineage
   */
  clear(): void {
    this.saveHistory();
    this.lineage = {
      nodes: [],
      edges: [],
      version: this.lineage.version + 1,
      createdAt: this.lineage.createdAt,
      updatedAt: new Date().toISOString()
    };
  }
  
  // Private helper methods
  
  private addNode(node: LineageNode): void {
    if (!this.lineage.nodes.find(n => n.id === node.id)) {
      this.lineage.nodes.push(node);
    }
  }
  
  private addEdge(edge: LineageEdge): void {
    const exists = this.lineage.edges.find(
      e => e.source === edge.source && e.target === edge.target && e.operation === edge.operation
    );
    if (!exists) {
      this.lineage.edges.push(edge);
    }
  }
  
  private saveHistory(): void {
    this.history.push(JSON.parse(JSON.stringify(this.lineage)));
    if (this.history.length > this.maxHistorySize) {
      this.history.shift();
    }
  }
  
  private updateTimestamp(): void {
    this.lineage.version++;
    this.lineage.updatedAt = new Date().toISOString();
  }
  
  private sanitizeId(id: string): string {
    return id.replace(/[^a-zA-Z0-9_]/g, '_');
  }
}

// Export singleton
export const dataLineageService = new DataLineageService();
