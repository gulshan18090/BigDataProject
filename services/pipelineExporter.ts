/**
 * Pipeline Code Exporter
 * 
 * Generates production-ready code from pipeline specifications:
 * - SQL for ad-hoc queries
 * - dbt models for transformation layers
 * - PySpark jobs for backend execution (via SparkJobGenerator)
 * - Pandas scripts for local analysis
 * 
 * For enterprise Spark pipelines, use SparkJobGenerator directly with
 * DeclarativePipelineSpec for full feature support (joins, aggregations,
 * validations, Delta Lake merge, etc.)
 */

import { PipelineConfig, PipelinePlan, TransformStep } from './pipelineEngine';
import { 
  DeclarativePipelineSpec, 
  ColumnTransform,
  JoinSpec,
  declarativePipelineGenerator 
} from './declarativePipeline';
import { 
  sparkJobGenerator, 
  SparkJobOptions, 
  GeneratedSparkJob 
} from './sparkJobGenerator';

export interface ExportOptions {
  format: 'python' | 'sql' | 'dbt' | 'spark' | 'pandas' | 'spark-declarative';
  includeComments: boolean;
  includeDataValidation: boolean;
  outputVariable?: string;
  
  // Spark-specific options
  sparkOptions?: Partial<SparkJobOptions>;
}

export interface ExportedCode {
  code: string;
  language: string;
  dependencies: string[];
  instructions: string[];
  
  // Extended for Spark declarative export
  configJson?: string;
  submitCommand?: string;
  complexity?: 'simple' | 'medium' | 'complex';
}

export class PipelineExporter {
  
  /**
   * Export pipeline to code.
   */
  exportPipeline(plan: PipelinePlan, options: ExportOptions): ExportedCode {
    switch (options.format) {
      case 'sql':
        return this.exportToSQL(plan, options);
      case 'dbt':
        return this.exportToDBT(plan, options);
      case 'spark':
        return this.exportToSpark(plan, options);
      case 'spark-declarative':
        throw new Error('Use exportDeclarativePipeline() for spark-declarative format');
      default:
        throw new Error(`Unsupported export format: ${options.format}`);
    }
  }
  
  /**
   * Export a DeclarativePipelineSpec to production PySpark code.
   * This is the recommended method for enterprise Spark backend execution.
   */
  exportDeclarativePipeline(
    spec: DeclarativePipelineSpec, 
    options: Partial<SparkJobOptions> = {}
  ): ExportedCode {
    const generated = sparkJobGenerator.compile(spec, options);
    
    return {
      code: generated.mainScript,
      language: 'python',
      dependencies: generated.requirements,
      instructions: generated.instructions,
      configJson: generated.configJson,
      submitCommand: generated.submitCommand,
      complexity: generated.complexity,
    };
  }
  
  /**
   * Export a DeclarativePipelineSpec to SQL (for ad-hoc queries).
   */
  exportDeclarativeToSQL(spec: DeclarativePipelineSpec, options: ExportOptions): ExportedCode {
    const lines: string[] = [];
    
    if (options.includeComments) {
      lines.push('-- ============================================');
      lines.push(`-- Pipeline: ${spec.name}`);
      lines.push(`-- Target: ${spec.targetTable}`);
      lines.push(`-- Generated: ${new Date().toISOString()}`);
      lines.push('-- ============================================');
      lines.push('');
    }
    
    lines.push('WITH');
    lines.push('');
    
    // Source CTEs
    for (const src of spec.sourceTables) {
      const tableName = this.sanitizeTableName(src.name);
      if (options.includeComments) {
        lines.push(`-- Source: ${src.name}`);
      }
      lines.push(`${tableName}_src AS (`);
      lines.push(`    SELECT * FROM ${tableName}`);
      lines.push('),');
      lines.push('');
    }
    
    // Join CTE
    if (spec.joins.length > 0) {
      lines.push('joined_data AS (');
      lines.push('    SELECT *');
      lines.push(`    FROM ${this.sanitizeTableName(spec.joins[0].leftTable)}_src t1`);
      
      for (let i = 0; i < spec.joins.length; i++) {
        const join = spec.joins[i];
        const alias = `t${i + 2}`;
        const joinType = join.joinType.toUpperCase();
        lines.push(`    ${joinType} JOIN ${this.sanitizeTableName(join.rightTable)}_src ${alias}`);
        const conditions = join.on.map(on => 
          `t1.${on.leftColumn} = ${alias}.${on.rightColumn}`
        ).join(' AND ');
        lines.push(`        ON ${conditions}`);
      }
      lines.push('),');
      lines.push('');
    }
    
    // Transformation CTE
    lines.push('transformed AS (');
    lines.push('    SELECT');
    
    const selectExprs: string[] = [];
    for (const transform of spec.transformations) {
      const expr = this.generateSQLTransformExpr(transform);
      selectExprs.push(`        ${expr}`);
    }
    lines.push(selectExprs.join(',\n'));
    
    if (spec.joins.length > 0) {
      lines.push('    FROM joined_data');
    } else if (spec.sourceTables.length > 0) {
      lines.push(`    FROM ${this.sanitizeTableName(spec.sourceTables[0].name)}_src`);
    }
    
    // Aggregation
    if (spec.aggregation) {
      lines.push(`    GROUP BY ${spec.aggregation.groupBy.join(', ')}`);
    }
    
    // Quality rules
    if (spec.qualityRules?.filterCondition) {
      lines.push(`    WHERE ${spec.qualityRules.filterCondition}`);
    }
    
    lines.push(')');
    lines.push('');
    
    // Final select
    lines.push('SELECT *');
    lines.push('FROM transformed');
    
    if (spec.qualityRules?.sortBy) {
      const orderBy = spec.qualityRules.sortBy.map(s => 
        `${s.column} ${s.order.toUpperCase()}`
      ).join(', ');
      lines.push(`ORDER BY ${orderBy}`);
    }
    
    if (spec.qualityRules?.limit) {
      lines.push(`LIMIT ${spec.qualityRules.limit}`);
    }
    
    lines.push(';');
    
    return {
      code: lines.join('\n'),
      language: 'sql',
      dependencies: [],
      instructions: [
        'Replace table names with actual database tables',
        'Adjust SQL syntax for your database dialect (PostgreSQL, Snowflake, etc.)',
        'Add indexes on join keys for performance',
      ],
    };
  }
  
  private generateSQLTransformExpr(transform: ColumnTransform): string {
    const srcCol = transform.sourceColumn;
    const tgtCol = transform.targetColumn;
    
    switch (transform.logic) {
      case 'direct':
        return srcCol === tgtCol ? srcCol : `${srcCol} AS ${tgtCol}`;
        
      case 'normalize_string':
        return `LOWER(TRIM(${srcCol})) AS ${tgtCol}`;
        
      case 'parse_date':
        return `CAST(${srcCol} AS DATE) AS ${tgtCol}`;
        
      case 'parse_number':
        return `CAST(${srcCol} AS DOUBLE) AS ${tgtCol}`;
        
      case 'coalesce':
        const defaultVal = transform.defaultValue !== undefined
          ? (typeof transform.defaultValue === 'string' ? `'${transform.defaultValue}'` : transform.defaultValue)
          : 'NULL';
        return `COALESCE(${srcCol}, ${defaultVal}) AS ${tgtCol}`;
        
      case 'cast':
        const sqlType = this.mapToSQLType(transform.targetType);
        return `CAST(${srcCol} AS ${sqlType}) AS ${tgtCol}`;
        
      case 'unit_convert':
        if (transform.unitConversion?.factor) {
          return `(${srcCol} * ${transform.unitConversion.factor}) AS ${tgtCol}`;
        } else if (transform.unitConversion?.formula) {
          const formula = transform.unitConversion.formula.replace(/value/g, srcCol);
          return `(${formula}) AS ${tgtCol}`;
        }
        return `${srcCol} AS ${tgtCol}`;
        
      case 'custom_expression':
        return `(${transform.expression || srcCol}) AS ${tgtCol}`;
        
      default:
        return `${srcCol} AS ${tgtCol}`;
    }
  }
  
  private mapToSQLType(dataType: any): string {
    const mapping: Record<string, string> = {
      'STRING': 'VARCHAR',
      'NUMBER': 'DOUBLE',
      'BOOLEAN': 'BOOLEAN',
      'DATE': 'DATE',
      'TIMESTAMP': 'TIMESTAMP',
    };
    return mapping[String(dataType)] || 'VARCHAR';
  }
  
  /**
   * Export to SQL
   */
  private exportToSQL(plan: PipelinePlan, options: ExportOptions): ExportedCode {
    const lines: string[] = [];
    
    // Header
    if (options.includeComments) {
      lines.push('-- ============================================');
      lines.push(`-- Data Pipeline: ${plan.targetSchema?.name || 'Untitled Pipeline'}`);
      lines.push(`-- Generated: ${new Date().toISOString()}`);
      lines.push('-- ============================================');
      lines.push('');
    }
    
    // Create view/CTE for unified data
    lines.push('WITH');
    lines.push('');
    
    // Source CTEs
    plan.inputTables.forEach((source, idx) => {
      const tableName = this.sanitizeTableName(source.name || `table_${idx + 1}`);
      if (options.includeComments) {
        lines.push(`-- Source: ${source.name}`);
      }
      lines.push(`${tableName}_source AS (`);
      lines.push(`    SELECT * FROM ${tableName}`);
      lines.push(`),`);
      lines.push('');
    });
    
    // NOTE: join and transform CTEs are omitted until PipelineConfig
    // exposes the necessary structures; by default we just select
    // from the first input table.
    lines.push('');
    if (options.includeComments) {
      lines.push('-- Final output (all columns from first source table)');
    }
    const firstTable = plan.inputTables.length > 0
      ? this.sanitizeTableName(plan.inputTables[0].name || 'table_1') + '_source'
      : '/* no_tables */';
    lines.push(`SELECT * FROM ${firstTable};`);
    
    return {
      code: lines.join('\n'),
      language: 'sql',
      dependencies: [],
      instructions: [
        'Replace table names with actual table/view names in your database',
        'Adjust data types and functions for your specific SQL dialect',
        'Execute in your SQL client or embed in application code'
      ]
    };
  }
  
  /**
   * Export to dbt model
   */
  private exportToDBT(plan: PipelinePlan, options: ExportOptions): ExportedCode {
    const lines: string[] = [];
    const modelName = this.sanitizeTableName(plan.targetSchema?.name || 'unified_data');
    
    // dbt model header
    lines.push('{{');
    lines.push('    config(');
    lines.push(`        materialized='table',`);
    lines.push(`        schema='marts'`);
    lines.push('    )');
    lines.push('}}');
    lines.push('');
    
    if (options.includeComments) {
      lines.push('{# ============================================ #}');
      lines.push(`{# Model: ${modelName} #}`);
      lines.push(`{# Generated: ${new Date().toISOString()} #}`);
      lines.push('{# ============================================ #}');
      lines.push('');
    }
    
    // Source references
    lines.push('WITH');
    lines.push('');
    
    plan.inputTables.forEach((source, idx) => {
      const tableName = this.sanitizeTableName(source.name || `table_${idx + 1}`);
      lines.push(`${tableName}_source AS (`);
      lines.push(`    SELECT * FROM {{ source('raw', '${tableName}') }}`);
      lines.push(`),`);
      lines.push('');
    });
    
    // Final select (simple passthrough of first source table)
    lines.push('final AS (');
    lines.push('    SELECT *');
    if (plan.inputTables.length > 0) {
      const first = this.sanitizeTableName(plan.inputTables[0].name || 'table_1');
      lines.push(`    FROM ${first}_source`);
    } else {
      lines.push('    FROM /* no_tables */');
    }
    lines.push(')');
    lines.push('');
    lines.push('SELECT * FROM final');
    
    return {
      code: lines.join('\n'),
      language: 'sql',
      dependencies: ['dbt-core'],
      instructions: [
        `Save as models/marts/${modelName}.sql`,
        'Create corresponding source definition in models/sources.yml',
        'Run with: dbt run --select ' + modelName
      ]
    };
  }
  
  /**
   * Export to PySpark
   */
  private exportToSpark(plan: PipelinePlan, options: ExportOptions): ExportedCode {
    const lines: string[] = [];
    const dependencies = ['pyspark'];
    
    // Header
    if (options.includeComments) {
      lines.push('"""');
      lines.push(`PySpark Pipeline: ${plan.targetSchema?.name || 'Untitled Pipeline'}`);
      lines.push(`Generated: ${new Date().toISOString()}`);
      lines.push('"""');
      lines.push('');
    }
    
    // Imports
    lines.push('from pyspark.sql import SparkSession');
    lines.push('from pyspark.sql.functions import *');
    lines.push('from pyspark.sql.types import *');
    lines.push('');
    
    // Create Spark session
    lines.push('# Initialize Spark session');
    lines.push('spark = SparkSession.builder \\');
    lines.push(`    .appName("${plan.targetSchema?.name || 'DataPipeline'}") \\`);
    lines.push('    .getOrCreate()');
    lines.push('');
    
    // Load sources
    lines.push('def run_pipeline(input_paths: dict) -> "DataFrame":');
    lines.push('    """Execute the Spark data pipeline."""');
    lines.push('');
    
    if (options.includeComments) {
      lines.push('    # Load source data');
    }
    
    plan.inputTables.forEach((source, idx) => {
      const varName = this.sanitizeTableName(source.name || `table_${idx + 1}`);
      lines.push(`    ${varName} = spark.read.csv(`);
      lines.push(`        input_paths["${source.name}"],`);
      lines.push(`        header=True,`);
      lines.push(`        inferSchema=True`);
      lines.push(`    )`);
    });
    lines.push('');
    
    // Joins and transformations are omitted until the pipeline engine
    // exposes a stable plan API that can be rendered here.
    
    lines.push('    return result');
    lines.push('');
    lines.push('');
    lines.push('if __name__ == "__main__":');
    lines.push('    input_paths = {');
    plan.inputTables.forEach((source, idx) => {
      const key = this.sanitizeTableName(source.name || `table_${idx + 1}`);
      lines.push(`        "${key}": "path/to/${key}.csv",`);
    });
    lines.push('    }');
    lines.push('    result = run_pipeline(input_paths)');
    lines.push('    result.show(20)');
    lines.push('    print(f"Total rows: {result.count()}")');
    
    return {
      code: lines.join('\n'),
      language: 'python',
      dependencies,
      instructions: [
        'Install PySpark: pip install pyspark',
        'Update input_paths with actual file paths',
        'Run with: spark-submit pipeline.py'
      ]
    };
  }
  
  /**
   * Generate Python transformation code
   */
  // NOTE: Transformation structures are not yet wired from PipelineEngine;
  // these helpers remain for future extension and are typed loosely for now.
  private generatePythonTransform(transform: any, indent: string): string {
    switch (transform.type) {
      case 'rename':
        return `${indent}result = result.rename(columns={"${transform.sourceColumn}": "${transform.targetColumn}"})`;
      case 'cast':
        return `${indent}result["${transform.targetColumn}"] = result["${transform.sourceColumn}"].astype("${transform.targetType}")`;
      case 'filter':
        return `${indent}result = result.query("${transform.expression}")`;
      case 'derive':
        return `${indent}result["${transform.targetColumn}"] = ${transform.expression}`;
      default:
        return `${indent}# TODO: Implement ${transform.type} transformation`;
    }
  }
  
  /**
   * Generate Pandas transformation code
   */
  private generatePandasTransform(transform: any, indent: string): string {
    switch (transform.type) {
      case 'rename':
        return `${indent}result = result.rename(columns={"${transform.sourceColumn}": "${transform.targetColumn}"})`;
      case 'cast':
        const pdType = this.mapToPandasType(transform.targetType || 'string');
        return `${indent}result["${transform.targetColumn}"] = result["${transform.sourceColumn}"].astype("${pdType}")`;
      case 'filter':
        return `${indent}result = result[${transform.expression}]`;
      case 'derive':
        return `${indent}result["${transform.targetColumn}"] = ${transform.expression}`;
      case 'fillna':
        return `${indent}result["${transform.targetColumn}"] = result["${transform.sourceColumn}"].fillna(${transform.defaultValue})`;
      default:
        return `${indent}# TODO: Implement ${transform.type} transformation`;
    }
  }
  
  /**
   * Generate SQL transformation expression
   */
  private generateSQLTransform(transform: any): string {
    switch (transform.type) {
      case 'rename':
        return `${transform.sourceColumn} AS ${transform.targetColumn}`;
      case 'cast':
        return `CAST(${transform.sourceColumn} AS ${transform.targetType}) AS ${transform.targetColumn}`;
      case 'derive':
        return `(${transform.expression}) AS ${transform.targetColumn}`;
      case 'fillna':
        return `COALESCE(${transform.sourceColumn}, ${transform.defaultValue}) AS ${transform.targetColumn}`;
      default:
        return '';
    }
  }
  
  /**
   * Generate Spark transformation code
   */
  private generateSparkTransform(transform: any, indent: string): string {
    switch (transform.type) {
      case 'rename':
        return `${indent}result = result.withColumnRenamed("${transform.sourceColumn}", "${transform.targetColumn}")`;
      case 'cast':
        return `${indent}result = result.withColumn("${transform.targetColumn}", col("${transform.sourceColumn}").cast("${transform.targetType}"))`;
      case 'filter':
        return `${indent}result = result.filter("${transform.expression}")`;
      case 'derive':
        return `${indent}result = result.withColumn("${transform.targetColumn}", expr("${transform.expression}"))`;
      case 'fillna':
        return `${indent}result = result.fillna(${transform.defaultValue}, subset=["${transform.sourceColumn}"])`;
      default:
        return `${indent}# TODO: Implement ${transform.type} transformation`;
    }
  }
  
  /**
   * Sanitize table name for use as variable
   */
  private sanitizeTableName(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/^[0-9]/, '_$&');
  }
  
  /**
   * Map type to Pandas dtype
   */
  private mapToPandasType(type: string): string {
    const mapping: Record<string, string> = {
      'string': 'str',
      'integer': 'int64',
      'float': 'float64',
      'boolean': 'bool',
      'date': 'datetime64[ns]',
      'timestamp': 'datetime64[ns]'
    };
    return mapping[type.toLowerCase()] || 'object';
  }
}

// Export singleton
export const pipelineExporter = new PipelineExporter();
