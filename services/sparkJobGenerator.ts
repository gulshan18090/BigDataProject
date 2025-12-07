/**
 * Spark Job Generator Service
 * 
 * Compiles DeclarativePipelineSpec into production-ready PySpark code
 * for execution on the Spark backend (Spark cluster + Delta Lake + MinIO).
 * 
 * Architecture:
 *   DeclarativePipelineSpec (JSON)
 *         ↓
 *   SparkJobGenerator.compile()
 *         ↓
 *   PySpark Code + Config JSON
 *         ↓
 *   Submit to Spark Master (docker-compose)
 *         ↓
 *   Bronze → Silver → Gold Delta tables
 * 
 * Features:
 * - Full join tree generation with broadcast hints
 * - Column-level transformations with concept-aware unit conversion
 * - Aggregation for grain alignment (daily→monthly, etc.)
 * - Data quality validations inline
 * - Deduplication and filtering
 * - Delta Lake MERGE support for upserts
 * - Lineage metadata as table properties
 */

import {
  DeclarativePipelineSpec,
  ColumnTransform,
  JoinSpec,
  ValidationSpec,
  AggregationSpec,
  UnitConversion,
  UNIT_CONVERSIONS,
  TransformLogic,
  AggregationRule,
} from './declarativePipeline';
import { DataType } from '../types';

// ============================================================================
// GENERATED CODE STRUCTURES
// ============================================================================

export interface GeneratedSparkJob {
  /** Main PySpark script */
  mainScript: string;
  
  /** Config JSON to be loaded by the Spark job */
  configJson: string;
  
  /** Requirements.txt for dependencies */
  requirements: string[];
  
  /** Spark submit command */
  submitCommand: string;
  
  /** Deployment instructions */
  instructions: string[];
  
  /** Estimated complexity for resource allocation */
  complexity: 'simple' | 'medium' | 'complex';
}

export interface SparkJobOptions {
  /** Output format: delta, parquet, or csv */
  outputFormat: 'delta' | 'parquet' | 'csv';
  
  /** Write mode: append, overwrite, or merge (upsert) */
  writeMode: 'append' | 'overwrite' | 'merge';
  
  /** Merge key columns (required if writeMode is 'merge') */
  mergeKeys?: string[];
  
  /** Enable Delta Lake time travel */
  enableTimeTravel?: boolean;
  
  /** Partition columns for output */
  partitionBy?: string[];
  
  /** Storage tier: bronze, silver, gold */
  storageTier: 'bronze' | 'silver' | 'gold';
  
  /** Include inline data quality checks */
  includeValidations: boolean;
  
  /** Generate Spark SQL or DataFrame API */
  codeStyle: 'dataframe' | 'sql';
  
  /** Include verbose comments */
  verbose: boolean;
}

const DEFAULT_OPTIONS: SparkJobOptions = {
  outputFormat: 'delta',
  writeMode: 'overwrite',
  storageTier: 'silver',
  includeValidations: true,
  codeStyle: 'dataframe',
  verbose: true,
};

// ============================================================================
// SPARK JOB GENERATOR
// ============================================================================

export class SparkJobGenerator {
  
  /**
   * Compile a DeclarativePipelineSpec into a complete PySpark job
   */
  compile(spec: DeclarativePipelineSpec, options: Partial<SparkJobOptions> = {}): GeneratedSparkJob {
    const opts = { ...DEFAULT_OPTIONS, ...options };
    
    const lines: string[] = [];
    const configObj: Record<string, any> = {};
    
    // Header
    lines.push(this.generateHeader(spec, opts));
    
    // Imports
    lines.push(this.generateImports(spec, opts));
    
    // Configuration loading
    lines.push(this.generateConfigLoader());
    
    // UDF definitions (unit conversions)
    lines.push(this.generateUDFs(spec));
    
    // Spark session creation
    lines.push(this.generateSparkSession(spec, opts));
    
    // Main pipeline function
    lines.push(this.generateMainPipeline(spec, opts));
    
    // Entry point
    lines.push(this.generateEntryPoint(spec, opts));
    
    // Build config JSON
    configObj.spec = spec;
    configObj.options = opts;
    configObj.generatedAt = new Date().toISOString();
    
    // Estimate complexity
    const complexity = this.estimateComplexity(spec);
    
    return {
      mainScript: lines.join('\n'),
      configJson: JSON.stringify(configObj, null, 2),
      requirements: this.getRequirements(opts),
      submitCommand: this.generateSubmitCommand(spec, opts),
      instructions: this.generateInstructions(spec, opts),
      complexity,
    };
  }
  
  // ==========================================================================
  // CODE GENERATION HELPERS
  // ==========================================================================
  
  private generateHeader(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string {
    const lines: string[] = [];
    lines.push('"""');
    lines.push(`PySpark Pipeline: ${spec.name}`);
    lines.push(`Target Table: ${spec.targetTable}`);
    lines.push(`Generated: ${new Date().toISOString()}`);
    lines.push(`Version: ${spec.version}`);
    lines.push('');
    lines.push('This is an auto-generated Spark job from Data Atelier declarative pipeline.');
    lines.push(`Table Ontology: ${spec.tableOntology}`);
    lines.push(`Grain: ${spec.grain}`);
    lines.push('');
    lines.push('Source Tables:');
    for (const src of spec.sourceTables) {
      lines.push(`  - ${src.name} (${src.format}, ~${src.rowCountEstimate || '?'} rows)`);
    }
    lines.push('');
    lines.push(`Lineage: ${spec.lineage.sourceFiles.join(', ')}`);
    lines.push('"""');
    lines.push('');
    return lines.join('\n');
  }
  
  private generateImports(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string {
    const lines: string[] = [];
    lines.push('from pyspark.sql import SparkSession, DataFrame');
    lines.push('from pyspark.sql.functions import (');
    lines.push('    col, lit, when, coalesce, trim, lower, upper,');
    lines.push('    to_date, to_timestamp, date_format,');
    lines.push('    sum as spark_sum, avg as spark_avg, min as spark_min, max as spark_max,');
    lines.push('    first, last, count, countDistinct,');
    lines.push('    expr, broadcast, current_timestamp, monotonically_increasing_id');
    lines.push(')');
    lines.push('from pyspark.sql.types import (');
    lines.push('    StructType, StructField, StringType, IntegerType, LongType,');
    lines.push('    DoubleType, FloatType, BooleanType, DateType, TimestampType');
    lines.push(')');
    lines.push('from pyspark.sql.window import Window');
    
    if (opts.outputFormat === 'delta') {
      lines.push('from delta import DeltaTable');
      lines.push('from delta.tables import *');
    }
    
    lines.push('import json');
    lines.push('import os');
    lines.push('import sys');
    lines.push('from datetime import datetime');
    lines.push('from typing import Dict, List, Optional');
    lines.push('');
    return lines.join('\n');
  }
  
  private generateConfigLoader(): string {
    const lines: string[] = [];
    lines.push('# =============================================================================');
    lines.push('# CONFIGURATION');
    lines.push('# =============================================================================');
    lines.push('');
    lines.push('CONFIG_PATH = os.environ.get("PIPELINE_CONFIG", "/opt/spark/work-dir/configs/pipeline_config.json")');
    lines.push('MINIO_ENDPOINT = os.environ.get("MINIO_ENDPOINT", "http://minio:9000")');
    lines.push('MINIO_ACCESS_KEY = os.environ.get("MINIO_ACCESS_KEY", "minioadmin")');
    lines.push('MINIO_SECRET_KEY = os.environ.get("MINIO_SECRET_KEY", "minioadmin")');
    lines.push('DATALAKE_BASE = os.environ.get("DATALAKE_BASE", "s3a://datalake")');
    lines.push('');
    lines.push('def load_config() -> dict:');
    lines.push('    """Load pipeline configuration from JSON file."""');
    lines.push('    try:');
    lines.push('        with open(CONFIG_PATH, "r") as f:');
    lines.push('            return json.load(f)');
    lines.push('    except Exception as e:');
    lines.push('        print(f"Warning: Could not load config: {e}")');
    lines.push('        return {}');
    lines.push('');
    return lines.join('\n');
  }
  
  private generateUDFs(spec: DeclarativePipelineSpec): string {
    const lines: string[] = [];
    lines.push('# =============================================================================');
    lines.push('# UNIT CONVERSION UDFS');
    lines.push('# =============================================================================');
    lines.push('');
    
    // Collect unique unit conversions needed
    const conversions = new Set<string>();
    for (const transform of spec.transformations) {
      if (transform.unitConversion) {
        const key = `${transform.unitConversion.from}_to_${transform.unitConversion.to}`;
        conversions.add(key);
      }
    }
    
    // Generate UDFs for each conversion
    for (const convKey of conversions) {
      const conv = UNIT_CONVERSIONS[convKey];
      if (!conv) continue;
      
      const funcName = `convert_${conv.from.replace(/[^a-z0-9]/gi, '_')}_to_${conv.to.replace(/[^a-z0-9]/gi, '_')}`;
      
      if (conv.factor) {
        lines.push(`def ${funcName}(value):`);
        lines.push(`    """Convert ${conv.from} to ${conv.to} (factor: ${conv.factor})"""`);
        lines.push('    if value is None:');
        lines.push('        return None');
        lines.push(`    return float(value) * ${conv.factor}`);
        lines.push('');
      } else if (conv.formula) {
        lines.push(`def ${funcName}(value):`);
        lines.push(`    """Convert ${conv.from} to ${conv.to} using formula: ${conv.formula}"""`);
        lines.push('    if value is None:');
        lines.push('        return None');
        // Convert formula to Python
        const pyFormula = conv.formula.replace(/value/g, 'float(value)');
        lines.push(`    return ${pyFormula}`);
        lines.push('');
      }
    }
    
    lines.push('');
    return lines.join('\n');
  }
  
  private generateSparkSession(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string {
    const lines: string[] = [];
    lines.push('# =============================================================================');
    lines.push('# SPARK SESSION');
    lines.push('# =============================================================================');
    lines.push('');
    lines.push('def create_spark_session() -> SparkSession:');
    lines.push('    """Create Spark session with Delta Lake and S3 support."""');
    lines.push('    builder = SparkSession.builder \\');
    lines.push(`        .appName("${spec.name.replace(/"/g, '\\"')}") \\`);
    
    if (opts.outputFormat === 'delta') {
      lines.push('        .config("spark.jars.packages", ');
      lines.push('                "io.delta:delta-core_2.12:2.4.0,"');
      lines.push('                "org.apache.hadoop:hadoop-aws:3.3.4") \\');
      lines.push('        .config("spark.sql.extensions", "io.delta.sql.DeltaSparkSessionExtension") \\');
      lines.push('        .config("spark.sql.catalog.spark_catalog", "org.apache.spark.sql.delta.catalog.DeltaCatalog") \\');
    }
    
    lines.push('        .config("spark.hadoop.fs.s3a.endpoint", MINIO_ENDPOINT) \\');
    lines.push('        .config("spark.hadoop.fs.s3a.access.key", MINIO_ACCESS_KEY) \\');
    lines.push('        .config("spark.hadoop.fs.s3a.secret.key", MINIO_SECRET_KEY) \\');
    lines.push('        .config("spark.hadoop.fs.s3a.path.style.access", "true") \\');
    lines.push('        .config("spark.hadoop.fs.s3a.impl", "org.apache.hadoop.fs.s3a.S3AFileSystem")');
    lines.push('');
    lines.push('    return builder.getOrCreate()');
    lines.push('');
    return lines.join('\n');
  }
  
  private generateMainPipeline(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string {
    const lines: string[] = [];
    lines.push('# =============================================================================');
    lines.push('# MAIN PIPELINE');
    lines.push('# =============================================================================');
    lines.push('');
    lines.push('def run_pipeline(spark: SparkSession, input_paths: Dict[str, str]) -> DataFrame:');
    lines.push('    """');
    lines.push(`    Execute the ${spec.name} pipeline.`);
    lines.push('    ');
    lines.push('    Args:');
    lines.push('        spark: SparkSession instance');
    lines.push('        input_paths: Dict mapping source table names to file/table paths');
    lines.push('    ');
    lines.push('    Returns:');
    lines.push('        DataFrame: Transformed unified data');
    lines.push('    """');
    lines.push('');
    
    // Load source tables
    lines.push('    # -------------------------------------------------------------------------');
    lines.push('    # STEP 1: Load Source Tables');
    lines.push('    # -------------------------------------------------------------------------');
    
    for (const src of spec.sourceTables) {
      const varName = this.sanitizeVarName(src.name);
      lines.push(`    print(f"Loading source: ${src.name}")`);
      
      if (src.format === 'csv') {
        lines.push(`    ${varName} = spark.read.csv(`);
        lines.push(`        input_paths.get("${src.name}", "${src.path || `path/to/${src.name}.csv`}"),`);
        lines.push('        header=True,');
        lines.push('        inferSchema=True');
        lines.push('    )');
      } else if (src.format === 'parquet') {
        lines.push(`    ${varName} = spark.read.parquet(`);
        lines.push(`        input_paths.get("${src.name}", "${src.path || `path/to/${src.name}.parquet`}")`);
        lines.push('    )');
      } else if (src.format === 'delta') {
        lines.push(`    ${varName} = spark.read.format("delta").load(`);
        lines.push(`        input_paths.get("${src.name}", "${src.path || `{DATALAKE_BASE}/${opts.storageTier}/${src.name}`}")`);
        lines.push('    )');
      } else if (src.format === 'table') {
        lines.push(`    ${varName} = spark.table("${src.name}")`);
      } else {
        lines.push(`    ${varName} = spark.read.format("${src.format}").load(`);
        lines.push(`        input_paths.get("${src.name}", "${src.path || `path/to/${src.name}`}")`);
        lines.push('    )');
      }
      lines.push(`    print(f"  Loaded {${varName}.count()} rows from ${src.name}")`);
      lines.push('');
    }
    
    // Execute joins
    if (spec.joins.length > 0) {
      lines.push('    # -------------------------------------------------------------------------');
      lines.push('    # STEP 2: Join Tables');
      lines.push('    # -------------------------------------------------------------------------');
      lines.push(...this.generateJoins(spec, opts));
    } else if (spec.sourceTables.length === 1) {
      const firstVar = this.sanitizeVarName(spec.sourceTables[0].name);
      lines.push(`    joined_df = ${firstVar}`);
      lines.push('');
    }
    
    // Apply column transformations
    lines.push('    # -------------------------------------------------------------------------');
    lines.push('    # STEP 3: Column Transformations');
    lines.push('    # -------------------------------------------------------------------------');
    lines.push(...this.generateTransformations(spec, opts));
    
    // Apply aggregations if needed
    if (spec.aggregation) {
      lines.push('    # -------------------------------------------------------------------------');
      lines.push('    # STEP 4: Aggregation (Grain Alignment)');
      lines.push('    # -------------------------------------------------------------------------');
      lines.push(...this.generateAggregation(spec.aggregation, opts));
    }
    
    // Apply validations
    if (opts.includeValidations && spec.validations.length > 0) {
      lines.push('    # -------------------------------------------------------------------------');
      lines.push('    # STEP 5: Data Quality Validations');
      lines.push('    # -------------------------------------------------------------------------');
      lines.push(...this.generateValidations(spec.validations, opts));
    }
    
    // Apply quality rules (dedup, filter, sort)
    if (spec.qualityRules) {
      lines.push('    # -------------------------------------------------------------------------');
      lines.push('    # STEP 6: Quality Rules (Dedup, Filter, Sort)');
      lines.push('    # -------------------------------------------------------------------------');
      lines.push(...this.generateQualityRules(spec.qualityRules, opts));
    }
    
    // Add lineage columns
    lines.push('    # -------------------------------------------------------------------------');
    lines.push('    # STEP 7: Add Lineage Metadata');
    lines.push('    # -------------------------------------------------------------------------');
    lines.push('    result = result.withColumn("_pipeline_id", lit("' + spec.id + '"))');
    lines.push('    result = result.withColumn("_pipeline_version", lit("' + spec.version + '"))');
    lines.push('    result = result.withColumn("_processed_at", current_timestamp())');
    lines.push('');
    lines.push('    return result');
    lines.push('');
    
    return lines.join('\n');
  }
  
  private generateJoins(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string[] {
    const lines: string[] = [];
    
    // Build join order from spec
    // Start with first table, then join others in sequence
    if (spec.joins.length === 0) {
      return lines;
    }
    
    // Track which tables have been joined
    const joinedTables = new Set<string>();
    const firstJoin = spec.joins[0];
    
    // Start with left table of first join
    const startVar = this.sanitizeVarName(firstJoin.leftTable);
    lines.push(`    joined_df = ${startVar}`);
    joinedTables.add(firstJoin.leftTable);
    lines.push('');
    
    for (let i = 0; i < spec.joins.length; i++) {
      const join = spec.joins[i];
      const rightVar = this.sanitizeVarName(join.rightTable);
      
      if (opts.verbose) {
        lines.push(`    # Join ${i + 1}: ${join.leftTable} ${join.joinType.toUpperCase()} JOIN ${join.rightTable}`);
        lines.push(`    # Confidence: ${Math.round(join.confidence * 100)}%`);
        if (join.reasoning) {
          lines.push(`    # Reasoning: ${join.reasoning}`);
        }
      }
      
      // Check for broadcast hint
      const shouldBroadcast = spec.executionHints?.broadcastTables?.includes(join.rightTable);
      
      // Build join condition
      const joinConditions: string[] = [];
      for (const on of join.on) {
        if (joinedTables.has(join.leftTable)) {
          // Left table already in joined_df, use its column directly
          joinConditions.push(`col("${on.leftColumn}") == ${rightVar}["${on.rightColumn}"]`);
        } else {
          // Both columns from their respective DataFrames
          const leftVar = this.sanitizeVarName(join.leftTable);
          joinConditions.push(`${leftVar}["${on.leftColumn}"] == ${rightVar}["${on.rightColumn}"]`);
        }
      }
      
      const joinCond = joinConditions.join(' & ');
      const joinType = this.mapJoinType(join.joinType);
      
      if (shouldBroadcast) {
        lines.push(`    joined_df = joined_df.join(`);
        lines.push(`        broadcast(${rightVar}),`);
        lines.push(`        ${joinCond},`);
        lines.push(`        "${joinType}"`);
        lines.push('    )');
      } else {
        lines.push(`    joined_df = joined_df.join(`);
        lines.push(`        ${rightVar},`);
        lines.push(`        ${joinCond},`);
        lines.push(`        "${joinType}"`);
        lines.push('    )');
      }
      
      joinedTables.add(join.rightTable);
      lines.push('');
    }
    
    return lines;
  }
  
  private generateTransformations(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string[] {
    const lines: string[] = [];
    
    // Group transformations by target column for cleaner code
    const selectExprs: string[] = [];
    
    for (const transform of spec.transformations) {
      if (opts.verbose) {
        lines.push(`    # Transform: ${transform.sourceColumn} → ${transform.targetColumn}`);
        if (transform.conceptId) {
          lines.push(`    #   Concept: ${transform.conceptName || transform.conceptId}`);
        }
        if (transform.reasoning) {
          lines.push(`    #   ${transform.reasoning}`);
        }
      }
      
      const expr = this.generateTransformExpr(transform);
      selectExprs.push(expr);
    }
    
    // Build the select statement
    if (selectExprs.length > 0) {
      lines.push('    result = joined_df.select(');
      for (let i = 0; i < selectExprs.length; i++) {
        const comma = i < selectExprs.length - 1 ? ',' : '';
        lines.push(`        ${selectExprs[i]}${comma}`);
      }
      lines.push('    )');
    } else {
      lines.push('    result = joined_df');
    }
    lines.push('');
    
    return lines;
  }
  
  private generateTransformExpr(transform: ColumnTransform): string {
    const srcCol = `col("${transform.sourceColumn}")`;
    const alias = `.alias("${transform.targetColumn}")`;
    
    switch (transform.logic) {
      case 'direct':
        return `${srcCol}${alias}`;
        
      case 'normalize_string':
        return `trim(lower(${srcCol}))${alias}`;
        
      case 'parse_date':
        return `to_date(${srcCol})${alias}`;
        
      case 'parse_number':
        return `${srcCol}.cast("double")${alias}`;
        
      case 'coalesce':
        const defaultVal = transform.defaultValue !== undefined
          ? (typeof transform.defaultValue === 'string' ? `"${transform.defaultValue}"` : transform.defaultValue)
          : 'None';
        return `coalesce(${srcCol}, lit(${defaultVal}))${alias}`;
        
      case 'cast':
        const sparkType = this.mapToSparkType(transform.targetType);
        return `${srcCol}.cast("${sparkType}")${alias}`;
        
      case 'unit_convert':
        if (transform.unitConversion) {
          if (transform.unitConversion.factor) {
            return `(${srcCol} * ${transform.unitConversion.factor})${alias}`;
          } else if (transform.unitConversion.formula) {
            // Replace 'value' with the column reference
            const formula = transform.unitConversion.formula
              .replace(/value/g, srcCol);
            return `(${formula})${alias}`;
          }
        }
        return `${srcCol}${alias}`;
        
      case 'custom_expression':
        if (transform.expression) {
          return `expr("${transform.expression.replace(/"/g, '\\"')}")${alias}`;
        }
        return `${srcCol}${alias}`;
        
      default:
        return `${srcCol}${alias}`;
    }
  }
  
  private generateAggregation(agg: AggregationSpec, opts: SparkJobOptions): string[] {
    const lines: string[] = [];
    
    if (opts.verbose) {
      lines.push(`    # Grain transformation: ${agg.sourceGrain} → ${agg.targetGrain}`);
      lines.push(`    # Group by: ${agg.groupBy.join(', ')}`);
    }
    
    // Build aggregation expressions
    const aggExprs: string[] = [];
    for (const [col, rule] of Object.entries(agg.columnRules)) {
      const aggFunc = this.mapAggRule(rule);
      aggExprs.push(`${aggFunc}("${col}").alias("${col}")`);
    }
    
    lines.push('    result = result.groupBy(');
    for (let i = 0; i < agg.groupBy.length; i++) {
      const comma = i < agg.groupBy.length - 1 ? ',' : '';
      lines.push(`        "${agg.groupBy[i]}"${comma}`);
    }
    lines.push('    ).agg(');
    for (let i = 0; i < aggExprs.length; i++) {
      const comma = i < aggExprs.length - 1 ? ',' : '';
      lines.push(`        ${aggExprs[i]}${comma}`);
    }
    lines.push('    )');
    lines.push('');
    
    return lines;
  }
  
  private generateValidations(validations: ValidationSpec[], opts: SparkJobOptions): string[] {
    const lines: string[] = [];
    
    for (const val of validations) {
      const colRef = `col("${val.column}")`;
      let condition = '';
      
      switch (val.rule) {
        case 'mustBePositive':
          condition = `${colRef} > 0`;
          break;
        case 'mustBeNonNull':
          condition = `${colRef}.isNotNull()`;
          break;
        case 'mustBeNonNegative':
          condition = `${colRef} >= 0`;
          break;
        case 'mustBeInRange':
          if (val.params?.min !== undefined && val.params?.max !== undefined) {
            condition = `(${colRef} >= ${val.params.min}) & (${colRef} <= ${val.params.max})`;
          }
          break;
        case 'mustMatchPattern':
          if (val.params?.pattern) {
            condition = `${colRef}.rlike("${val.params.pattern}")`;
          }
          break;
        case 'mustBeUnique':
          // This requires a different approach - window function
          lines.push(`    # Validation: ${val.column} must be unique`);
          lines.push(`    window_spec = Window.partitionBy("${val.column}")`);
          lines.push(`    result = result.withColumn("_dup_count", count("*").over(window_spec))`);
          if (val.severity === 'error') {
            lines.push('    result = result.filter(col("_dup_count") == 1).drop("_dup_count")');
          } else {
            lines.push('    result = result.withColumn("_validation_warning", ');
            lines.push('        when(col("_dup_count") > 1, lit("Duplicate detected")).otherwise(lit(None))');
            lines.push('    ).drop("_dup_count")');
          }
          continue; // Skip the generic filter below
        default:
          continue;
      }
      
      if (condition) {
        if (opts.verbose) {
          lines.push(`    # Validation: ${val.column} ${val.rule}`);
        }
        
        if (val.severity === 'error') {
          // Filter out invalid rows
          lines.push(`    result = result.filter(${condition})`);
        } else {
          // Add warning column
          lines.push(`    result = result.withColumn("_val_${val.column}",`);
          lines.push(`        when(~(${condition}), lit("${val.message || val.rule}")).otherwise(lit(None))`);
          lines.push('    )');
        }
      }
    }
    
    lines.push('');
    return lines;
  }
  
  private generateQualityRules(rules: NonNullable<DeclarativePipelineSpec['qualityRules']>, opts: SparkJobOptions): string[] {
    const lines: string[] = [];
    
    // Deduplication
    if (rules.deduplicateBy && rules.deduplicateBy.length > 0) {
      if (opts.verbose) {
        lines.push(`    # Deduplicate by: ${rules.deduplicateBy.join(', ')}`);
      }
      lines.push('    result = result.dropDuplicates([');
      for (let i = 0; i < rules.deduplicateBy.length; i++) {
        const comma = i < rules.deduplicateBy.length - 1 ? ',' : '';
        lines.push(`        "${rules.deduplicateBy[i]}"${comma}`);
      }
      lines.push('    ])');
      lines.push('');
    }
    
    // Filter condition
    if (rules.filterCondition) {
      if (opts.verbose) {
        lines.push(`    # Filter: ${rules.filterCondition}`);
      }
      lines.push(`    result = result.filter("${rules.filterCondition.replace(/"/g, '\\"')}")`);
      lines.push('');
    }
    
    // Sort
    if (rules.sortBy && rules.sortBy.length > 0) {
      if (opts.verbose) {
        lines.push(`    # Sort by: ${rules.sortBy.map(s => `${s.column} ${s.order}`).join(', ')}`);
      }
      const sortExprs = rules.sortBy.map(s => 
        s.order === 'desc' ? `col("${s.column}").desc()` : `col("${s.column}").asc()`
      );
      lines.push(`    result = result.orderBy(${sortExprs.join(', ')})`);
      lines.push('');
    }
    
    // Limit
    if (rules.limit) {
      lines.push(`    result = result.limit(${rules.limit})`);
      lines.push('');
    }
    
    return lines;
  }
  
  private generateEntryPoint(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string {
    const lines: string[] = [];
    
    lines.push('# =============================================================================');
    lines.push('# WRITE OUTPUT');
    lines.push('# =============================================================================');
    lines.push('');
    lines.push('def write_output(df: DataFrame, output_path: str, options: dict) -> None:');
    lines.push('    """Write the result DataFrame to storage."""');
    lines.push('    write_mode = options.get("write_mode", "overwrite")');
    lines.push('    partition_by = options.get("partition_by", [])');
    lines.push('');
    
    if (opts.outputFormat === 'delta') {
      lines.push('    if write_mode == "merge" and options.get("merge_keys"):');
      lines.push('        # Delta Lake MERGE (upsert)');
      lines.push('        merge_keys = options["merge_keys"]');
      lines.push('        merge_condition = " AND ".join([f"target.{k} = source.{k}" for k in merge_keys])');
      lines.push('        ');
      lines.push('        if DeltaTable.isDeltaTable(spark, output_path):');
      lines.push('            delta_table = DeltaTable.forPath(spark, output_path)');
      lines.push('            delta_table.alias("target").merge(');
      lines.push('                df.alias("source"),');
      lines.push('                merge_condition');
      lines.push('            ).whenMatchedUpdateAll().whenNotMatchedInsertAll().execute()');
      lines.push('        else:');
      lines.push('            # First write - create table');
      lines.push('            writer = df.write.format("delta").mode("overwrite")');
      lines.push('            if partition_by:');
      lines.push('                writer = writer.partitionBy(*partition_by)');
      lines.push('            writer.save(output_path)');
      lines.push('    else:');
      lines.push('        writer = df.write.format("delta").mode(write_mode)');
      lines.push('        if partition_by:');
      lines.push('            writer = writer.partitionBy(*partition_by)');
      lines.push('        writer.option("mergeSchema", "true").save(output_path)');
    } else if (opts.outputFormat === 'parquet') {
      lines.push('    writer = df.write.format("parquet").mode(write_mode)');
      lines.push('    if partition_by:');
      lines.push('        writer = writer.partitionBy(*partition_by)');
      lines.push('    writer.save(output_path)');
    } else {
      lines.push('    writer = df.write.format("csv").mode(write_mode).option("header", "true")');
      lines.push('    if partition_by:');
      lines.push('        writer = writer.partitionBy(*partition_by)');
      lines.push('    writer.save(output_path)');
    }
    
    lines.push('');
    lines.push('');
    lines.push('# =============================================================================');
    lines.push('# ENTRY POINT');
    lines.push('# =============================================================================');
    lines.push('');
    lines.push('if __name__ == "__main__":');
    lines.push('    print("=" * 80)');
    lines.push(`    print("Starting Pipeline: ${spec.name}")`);
    lines.push('    print("=" * 80)');
    lines.push('');
    lines.push('    # Load configuration');
    lines.push('    config = load_config()');
    lines.push('');
    lines.push('    # Create Spark session');
    lines.push('    spark = create_spark_session()');
    lines.push('    spark.sparkContext.setLogLevel("WARN")');
    lines.push('');
    lines.push('    # Define input paths (override with config or environment)');
    lines.push('    input_paths = {');
    
    for (const src of spec.sourceTables) {
      const defaultPath = src.path || `{DATALAKE_BASE}/bronze/${src.name}`;
      lines.push(`        "${src.name}": os.environ.get("INPUT_${src.name.toUpperCase()}", f"${defaultPath}"),`);
    }
    
    lines.push('    }');
    lines.push('');
    lines.push('    # Run pipeline');
    lines.push('    result = run_pipeline(spark, input_paths)');
    lines.push('');
    lines.push('    # Show sample');
    lines.push('    print("\\nSample output:")');
    lines.push('    result.show(20, truncate=False)');
    lines.push('    print(f"\\nTotal rows: {result.count()}")');
    lines.push('');
    
    // Output path
    const outputPath = `{DATALAKE_BASE}/${opts.storageTier}/${spec.targetTable}`;
    lines.push(`    # Write output to ${opts.storageTier} layer`);
    lines.push(`    output_path = os.environ.get("OUTPUT_PATH", f"${outputPath}")`);
    lines.push('    write_options = {');
    lines.push(`        "write_mode": "${opts.writeMode}",`);
    
    if (opts.partitionBy && opts.partitionBy.length > 0) {
      lines.push(`        "partition_by": ${JSON.stringify(opts.partitionBy)},`);
    } else if (spec.executionHints?.partitionBy) {
      lines.push(`        "partition_by": ${JSON.stringify(spec.executionHints.partitionBy)},`);
    }
    
    if (opts.writeMode === 'merge' && opts.mergeKeys) {
      lines.push(`        "merge_keys": ${JSON.stringify(opts.mergeKeys)},`);
    }
    
    lines.push('    }');
    lines.push('    write_output(result, output_path, write_options)');
    lines.push('');
    lines.push(`    print(f"\\nPipeline complete. Output written to: {output_path}")`);
    lines.push('    print("=" * 80)');
    lines.push('');
    lines.push('    spark.stop()');
    
    return lines.join('\n');
  }
  
  // ==========================================================================
  // UTILITY METHODS
  // ==========================================================================
  
  private sanitizeVarName(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/^[0-9]/, '_$&')
      .replace(/__+/g, '_');
  }
  
  private mapJoinType(joinType: string): string {
    const mapping: Record<string, string> = {
      'inner': 'inner',
      'left': 'left',
      'right': 'right',
      'outer': 'outer',
      'cross': 'cross',
      'left_outer': 'left_outer',
      'right_outer': 'right_outer',
      'full': 'outer',
      'full_outer': 'outer',
    };
    return mapping[joinType.toLowerCase()] || 'inner';
  }
  
  private mapToSparkType(dataType: DataType): string {
    switch (dataType) {
      case DataType.STRING: return 'string';
      case DataType.NUMBER: return 'double';
      case DataType.BOOLEAN: return 'boolean';
      case DataType.DATE: return 'date';
      case DataType.TIMESTAMP: return 'timestamp';
      default: return 'string';
    }
  }
  
  private mapAggRule(rule: AggregationRule): string {
    const mapping: Record<AggregationRule, string> = {
      'SUM': 'spark_sum',
      'AVG': 'spark_avg',
      'MIN': 'spark_min',
      'MAX': 'spark_max',
      'FIRST': 'first',
      'LAST': 'last',
      'COUNT': 'count',
      'COUNT_DISTINCT': 'countDistinct',
    };
    return mapping[rule] || 'first';
  }
  
  private estimateComplexity(spec: DeclarativePipelineSpec): 'simple' | 'medium' | 'complex' {
    const tableCount = spec.sourceTables.length;
    const joinCount = spec.joins.length;
    const transformCount = spec.transformations.length;
    const hasAggregation = !!spec.aggregation;
    const validationCount = spec.validations.length;
    
    const totalRows = spec.sourceTables.reduce((sum, t) => sum + (t.rowCountEstimate || 0), 0);
    
    // Scoring
    let score = 0;
    score += tableCount * 2;
    score += joinCount * 3;
    score += transformCount;
    score += hasAggregation ? 5 : 0;
    score += validationCount;
    score += totalRows > 100000 ? 10 : totalRows > 10000 ? 5 : 0;
    
    if (score > 30) return 'complex';
    if (score > 15) return 'medium';
    return 'simple';
  }
  
  private getRequirements(opts: SparkJobOptions): string[] {
    const reqs = ['pyspark>=3.5.0'];
    if (opts.outputFormat === 'delta') {
      reqs.push('delta-spark>=2.4.0');
    }
    return reqs;
  }
  
  private generateSubmitCommand(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string {
    const jobName = this.sanitizeVarName(spec.name);
    const packages: string[] = [];
    
    if (opts.outputFormat === 'delta') {
      packages.push('io.delta:delta-core_2.12:2.4.0');
    }
    packages.push('org.apache.hadoop:hadoop-aws:3.3.4');
    
    let cmd = 'spark-submit \\\n';
    cmd += `  --master spark://spark-master:7077 \\\n`;
    cmd += `  --deploy-mode client \\\n`;
    cmd += `  --name "${spec.name}" \\\n`;
    cmd += `  --packages ${packages.join(',')} \\\n`;
    cmd += `  --conf spark.sql.extensions=io.delta.sql.DeltaSparkSessionExtension \\\n`;
    cmd += `  --conf spark.sql.catalog.spark_catalog=org.apache.spark.sql.delta.catalog.DeltaCatalog \\\n`;
    cmd += `  /opt/spark/work-dir/jobs/${jobName}.py`;
    
    return cmd;
  }
  
  private generateInstructions(spec: DeclarativePipelineSpec, opts: SparkJobOptions): string[] {
    const jobName = this.sanitizeVarName(spec.name);
    return [
      `1. Save the main script as: platform/spark/jobs/${jobName}.py`,
      `2. Save the config JSON as: platform/spark/configs/${jobName}_config.json`,
      `3. Ensure source data is available in MinIO at the specified paths`,
      `4. Start the platform: cd platform && docker-compose up -d`,
      `5. Submit the job: docker exec spark-master spark-submit /opt/spark/work-dir/jobs/${jobName}.py`,
      `6. Monitor via Spark UI at http://localhost:8083`,
      `7. View output in MinIO console at http://localhost:9001 (${opts.storageTier} bucket)`,
    ];
  }
}

// Export singleton
export const sparkJobGenerator = new SparkJobGenerator();
