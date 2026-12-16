import type { components } from './api.types';

type Schemas = components['schemas'];

export type ApiError = Schemas['ApiError'];
export type AuthResponse = Schemas['AuthResponse'];
export type LoginRequest = Schemas['LoginRequest'];
export type RegisterRequest = Schemas['RegisterRequest'];
export type UserPublic = Schemas['UserPublic'];
export type VerifyEmailRequest = Schemas['VerifyEmailRequest'];
export type ChecklistEntry = Schemas['ChecklistEntry'];
export type HealthResponse = Schemas['HealthResponse'];
export type Item = Schemas['Item'];
export type ItemKind = Schemas['ItemKind'];
export type ItemStatus = Schemas['ItemStatus'];
export type ItemWrite = Schemas['ItemWrite'];
export type LabelColor = Schemas['LabelColor'];
export type ReminderWeekday = Schemas['ReminderWeekday'];
export type Notification = Schemas['Notification'];
export type NotificationUpdate = Schemas['NotificationUpdate'];
export type Recurrence = Schemas['Recurrence'];
export type Rule = Schemas['Rule'];
export type RuleAction = Schemas['RuleAction'];
export type RuleCondition = Schemas['RuleCondition'];
export type RuleConfig = Schemas['RuleConfig'];
export type RuleTrigger = Schemas['RuleTrigger'];
export type RuleWrite = Schemas['RuleWrite'];
export type SyncEntity = Schemas['SyncEntity'];
export type SyncMutation = Schemas['SyncMutation'];
export type SyncOutcome = Schemas['SyncOutcome'];
export type SyncRequest = Schemas['SyncRequest'];
export type SyncResponse = Schemas['SyncResponse'];
export type SyncResult = Schemas['SyncResult'];

export type RuleTriggerType = RuleTrigger['type'];
export type RuleActionType = RuleAction['type'];
