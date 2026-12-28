import { Type } from 'typebox'

export const ErrorBody = Type.Object({ statusCode: Type.Integer(), error: Type.String(), message: Type.String() })
export const IdParams = Type.Object({ id: Type.String({ format: 'uuid' }) })
export const RoleSchema = Type.Union([Type.Literal('contributor'), Type.Literal('admin')])
export const UserBody = Type.Object({ id: Type.String(), email: Type.String(), name: Type.String(), role: RoleSchema })
