import createError from '@fastify/error'
import { Type } from 'typebox'

export const UnknownCollection = createError('UNKNOWN_COLLECTION', 'Unknown category', 409)

export const UnknownDocument = createError('UNKNOWN_DOCUMENT', 'Unknown document', 404)

export const DocumentId = Type.String({ pattern: '^[a-z0-9_/-]+$', maxLength: 300 })
export const ErrorBody = Type.Object({
  statusCode: Type.Integer(), error: Type.String(), message: Type.String(), params: Type.Optional(Type.Record(Type.String(), Type.Number())),
})
export const IdParams = Type.Object({ id: Type.String({ format: 'uuid' }) })
export const RoleSchema = Type.Union([Type.Literal('contributor'), Type.Literal('admin')])
export const UserBody = Type.Object({ id: Type.String(), email: Type.String(), name: Type.String(), role: RoleSchema })
export const SessionUserBody = Type.Object({ ...UserBody.properties, autoApprove: Type.Boolean() })
