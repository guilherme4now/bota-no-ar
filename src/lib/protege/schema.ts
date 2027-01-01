import { z } from 'zod';
import { sosSettingsSchema } from './sos';
export const questionIds = ['home','vehicle','wealth','devices','pix','incident','insurance','dependents','receipts','phone','twoFactor','banks'] as const;
export const answerSchema = z.enum(['yes','no','unknown','own','rent','family','often','sometimes','never','under10','under100','over100']);
export const answersSchema = z.record(z.enum(questionIds), answerSchema);
export const preferenceKeys = ['security','reminders','diagnosis','documents','support','commercial'] as const;
export const preferencesSchema = z.object({security:z.boolean(),reminders:z.boolean(),diagnosis:z.boolean(),documents:z.boolean(),support:z.boolean(),commercial:z.boolean()});
export const stateSchema = z.object({
  answers: answersSchema.default({}), diagnosticCompleted: z.boolean().default(false),
  completed: z.array(z.string().max(60)).max(50).default([]),
  quizAnswers: z.array(z.number().int().min(0).max(2)).max(10).default([]),
  emergency: z.record(z.string().max(30), z.array(z.number().int().min(0).max(20)).max(20)).default({}),
  preferences: preferencesSchema.default({security:false,reminders:false,diagnosis:false,documents:false,support:false,commercial:false}),
  consent: z.object({at:z.string().datetime(),purpose:z.literal('Lembretes educativos — simulação')}).nullable().default(null),
  paused: z.boolean().default(false),
  mockPhone: z.string().regex(/^55\d{10,11}$/).nullable().default(null),
  mockMessages: z.array(z.object({id:z.string().uuid(),kind:z.enum(['diagnosis','emergency','quiz','reminder','menu']),at:z.string().datetime(),text:z.string().max(1600),status:z.literal('simulated')})).max(30).default([]),
  reminded: z.array(z.string().max(60)).max(50).default([]),
  antiscamPhone: z.string().regex(/^55[1-9]\d{9,10}$/).nullable().default(null),
  registrationPhone: z.string().regex(/^55[1-9]\d{9,10}$/).nullable().default(null),
  sos: sosSettingsSchema.default({senderName:'',contacts:[]}),
}).strict();
export type ProtectionState = z.infer<typeof stateSchema>;
export type Answers = z.infer<typeof answersSchema>;
export const categories = ['Imóvel','Veículo','Celular','Notebook','Eletrônicos','Móveis','Joias','Equipamentos profissionais','Documentos','Outros'] as const;
export const fileSchema = z.object({path:z.string().max(250),name:z.string().min(1).max(150),kind:z.enum(['photo','receipt','warranty'])});
export const assetSchema = z.object({name:z.string().trim().min(2,'Informe o nome do bem.').max(100),category:z.enum(categories),value:z.number().finite().min(0).max(100000000),acquired:z.string().max(10).default(''),location:z.string().max(120).default(''),serial:z.string().max(120).default(''),warrantyEnd:z.string().max(10).default(''),protected:z.boolean().default(false),notes:z.string().max(1000).default(''),files:z.array(fileSchema).max(12).default([])}).strict();
export type AssetDetails = z.infer<typeof assetSchema>;
export interface ProtectionAsset {id:string; details:AssetDetails; updated_at:string}
export interface ProtectionData {state:ProtectionState; version:number; assets:ProtectionAsset[]; userId:string}
export const emptyState = (): ProtectionState => stateSchema.parse({});
export const money = (value:number):string => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0}).format(value);
