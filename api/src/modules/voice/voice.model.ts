import { Schema, model, type Types } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';

export const COMMAND_STATUSES = [
  'received',              // stored, waiting for the pipeline worker
  'processing',            // speech-to-text / translation / intent running
  'needs_repeat',          // low-confidence transcription: owner asked to say it again
  'needs_clarification',   // something required is missing (e.g. the price)
  'needs_choice',          // ambiguous customer/product: owner picks one (or "add new")
  'awaiting_confirmation', // business change ready; nothing happens until the owner confirms
  'answered',              // question answered from MongoDB (read-only, no confirmation needed)
  'executing', 'executed', 'partly_executed',
  'cancelled', 'superseded', 'expired',
  'rejected',              // unsupported / unrelated / invalid AI output
  'failed',                // technical failure (AI service down, bad audio, ...)
] as const;
export type CommandStatus = (typeof COMMAND_STATUSES)[number];
export const OPEN_STATUSES: CommandStatus[] = ['received', 'processing', 'needs_repeat', 'needs_clarification', 'needs_choice', 'awaiting_confirmation'];

const voiceCommandSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    language: { type: String, required: true },
    input: { type: String, enum: ['audio', 'text', 'english'], required: true },
    status: { type: String, enum: COMMAND_STATUSES, required: true, default: 'received' },
    replyTo: { type: Schema.Types.ObjectId },              // answer to a clarification question
    audioPath: { type: String },                           // removed as soon as the pipeline is done
    mimeType: { type: String },
    audioDeletedAt: { type: Date },
    textInput: { type: String, maxlength: 500 },
    transcript: { type: String },
    transcriptDisplay: { type: String },
    english: { type: String },
    sttConfidence: { type: Number },
    audioSeconds: { type: Number },
    intentRaw: { type: Schema.Types.Mixed },               // exactly what the AI returned (audit only, never executed)
    intentActions: { type: Schema.Types.Mixed },           // validated params (names, not ids)
    overrides: { type: Schema.Types.Mixed, default: {} },  // owner's choices for ambiguous names
    newCustomerData: { type: Schema.Types.Mixed, default: {} }, // { [key]: { name, phone } } when adding a new customer from choice
    actions: { type: Schema.Types.Mixed },                 // resolved actions shown on the confirmation card
    notes: { type: Schema.Types.Mixed },
    clarification: { type: Schema.Types.Mixed },
    choice: { type: Schema.Types.Mixed },
    answer: { type: Schema.Types.Mixed },
    results: { type: Schema.Types.Mixed },
    message: { type: Schema.Types.Mixed },                 // { code, text } for rejected/failed/needs_repeat
    models: { type: Schema.Types.Mixed },
    timingsMs: { type: Schema.Types.Mixed },
    expiresAt: { type: Date },
    confirmedAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: true, minimize: false },
);
voiceCommandSchema.plugin(tenantPlugin);
voiceCommandSchema.index({ tenantId: 1, createdAt: -1 });
voiceCommandSchema.index({ tenantId: 1, userId: 1, status: 1 });
export const VoiceCommand = model('VoiceCommand', voiceCommandSchema, 'voiceCommands');

// The "pending action" that confirmation consumes. Confirming is ONE atomic update
// (pending -> confirmed, only if not expired), so a double click cannot execute twice.
const pendingActionSchema = new Schema(
  {
    commandId: { type: Schema.Types.ObjectId, required: true },
    actions: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'confirmed', 'cancelled', 'expired'], default: 'pending' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
pendingActionSchema.plugin(tenantPlugin);
pendingActionSchema.index({ tenantId: 1, commandId: 1 }, { unique: true });
pendingActionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600 }); // housekeeping a day after expiry
export const PendingAction = model('PendingAction', pendingActionSchema, 'pendingActions');

export type VoiceCommandDoc = InstanceType<typeof VoiceCommand> & { _id: Types.ObjectId };
