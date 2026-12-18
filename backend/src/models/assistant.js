import mongoose from 'mongoose';

const { Schema } = mongoose;
const M = Schema.Types.Mixed;

const messageSchema = new Schema(
  {
    messageId: { type: String, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, maxlength: 16000 },
    analysisId: { type: String, default: null },
    citations: { type: [M], default: [] },
    retrievedChunksCount: { type: Number, default: 0 },
    totalIndexedChunks: { type: Number, default: 0 },
    responderMode: { type: String, default: null },
    suggestedFollowUps: { type: [String], default: [] },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: false }
);

const assistantThreadSchema = new Schema(
  {
    ownerId: { type: String, required: true, index: true },
    caseId: { type: String, required: true, index: true },
    messages: { type: [messageSchema], default: [] },
  },
  {
    timestamps: true,
    versionKey: false,
    bufferCommands: false,
  }
);

assistantThreadSchema.index({ ownerId: 1, caseId: 1 }, { unique: true });

export function assistantModels(connection = mongoose.connection) {
  const model = (name, schema, collection) =>
    connection.models[name] ?? connection.model(name, schema, collection);
  return {
    AssistantThread: model('AssistantThread', assistantThreadSchema, 'assistant_threads'),
  };
}
