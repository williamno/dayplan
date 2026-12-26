export type Scene = 'work' | 'family' | 'self' | 'rest'
export type Protection = 'protected' | 'normal' | 'flexible'
export type TaskType = 'recurring' | 'dated'
export type BlockMode = 'fixed' | 'flexible'
export type OccurrenceStatus = 'pending' | 'done' | 'skipped' | 'expired' | 'deferred'
export type OccurrenceSource = 'auto' | 'manual' | 'import'

/** 计划元信息。同一时间只有一份 archived=0 的计划生效。 */
export interface PlanMeta {
  id: string
  name: string
  version: number
  /** YYYY-MM-DD */
  start: string
  days: number
  importedAt: number
  rawJson: string
  archived: 0 | 1
}

export interface RemindRule {
  /** 提前多少分钟提醒，0 表示不提前 */
  before?: number
  /** 是否准点提醒，默认 true */
  atStart?: boolean
  /** 贪睡分钟 */
  snooze?: number
}

/** 任务模板。同一计划内 id 唯一。 */
export interface Block {
  /** 主键，形如 `${planId}::${id}` */
  pk: string
  planId: string
  id: string
  taskType: TaskType
  mode: BlockMode
  title: string
  scene: Scene
  protection: Protection
  weekdays?: number[]
  date?: string
  /** HH:mm */
  start?: string
  window?: { from: string; to: string }
  duration: number
  timesPerDay: number
  priority: number
  remind: RemindRule
  checklist: string[]
}

/** 某一天的具体安排。打卡只作用在这一层。 */
export interface Occurrence {
  id: string
  planId: string
  version: number
  blockId: string
  /** YYYY-MM-DD */
  date: string
  seq: number
  /** ISO 时间戳，flexible 且未落位时为空 */
  startAt?: string
  endAt?: string
  /** HH:mm */
  windowFrom?: string
  windowTo?: string
  status: OccurrenceStatus
  doneAt?: number
  skipReason?: string
  note?: string
  source: OccurrenceSource
  manualOverride: boolean
  parentOccurrenceId?: string
  recommendCount: number
  lastRecommendAt?: number
  /** 排程失败时记录原因，下次启动重试 */
  scheduleStatus?: 'ok' | 'failed'
}

export interface DayLog {
  /** YYYY-MM-DD，主键 */
  date: string
  /** 未完成原因，可选 */
  unfinishedReason?: string
  /** 精力 1-5，可选 */
  energy?: number
  /** 一句话，可选 */
  freeNote?: string
  updatedAt: number
}

export interface ScheduledNotif {
  id: number
  occurrenceId: string
  slot: 0 | 1 | 2 | 3
  at: number
}

export interface ProtectedPeriod {
  label: string
  /** HH:mm */
  from: string
  to: string
}

export interface Settings {
  id: 'app'
  workFrom: string
  workTo: string
  bufferMinutes: number
  quietFrom: string
  quietTo: string
  meals: ProtectedPeriod[]
  protection: ProtectedPeriod[]
  recommendationPausedUntil: number
  /** 窗口结束前是否提醒，默认关闭 */
  remindBeforeWindowEnd: boolean
  /** 最近一次备份时间 */
  lastBackupAt: number
  /** 计划源地址（GitHub raw / Gist 等静态 JSON） */
  planSourceUrl: string
  /** 启动时自动检查计划源 */
  planAutoUpdate: boolean
  lastPlanCheckAt: number
  lastPlanMessage: string
  /** 进入密码的哈希；为空表示使用默认密码 */
  passcodeHash: string
}

export interface ImportIssue {
  blockId?: string
  field?: string
  message: string
  level: 'error' | 'warning' | 'conflict'
}
