// Mirrors of the API's response models (src/analyst/api/schemas.py).

export type Row = Record<string, unknown>

export interface HealthResponse {
  status: string
  version: string
  provider: string | null
  model: string | null
}

export interface ColumnInfo {
  name: string
  dtype: string
  kind: 'numeric' | 'categorical' | 'date' | string
  missing_count: number
  unique_count: number
}

export interface DatasetSummary {
  dataset_id: string
  filename: string
  row_count: number
  column_count: number
  columns: ColumnInfo[]
  numeric_columns: string[]
  categorical_columns: string[]
  datetime_columns: string[]
  warnings: string[]
  created_at: string
}

export interface UploadResponse extends DatasetSummary {
  preview: Row[]
}

export interface SessionResponse {
  session_id: string
  dataset_id: string
  created_at: string
  turn_count: number
}

export interface StepInfo {
  number: number
  tool: string
  arguments: Record<string, unknown>
  row_count: number | null
  rows: Row[]
  error: string | null
}

export interface GroundingInfo {
  is_grounded: boolean
  checked: string[]
  unsupported: string[]
  sources: Record<string, number[]>
}

export interface ChartInfo {
  type: string
  title: string | null
  image_base64: string
}

export interface AnswerResponse {
  question: string
  answer: string
  kind: 'answer' | 'clarification' | 'incomplete' | string
  dataset_id: string
  session_id: string | null
  tools_used: string[]
  steps: StepInfo[]
  result: (Row & { rows?: Row[] }) | null
  grounding: GroundingInfo | null
  chart: ChartInfo | null
}

export interface ErrorResponse {
  detail: string
  code: string
}
