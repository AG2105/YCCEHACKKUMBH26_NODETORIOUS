export class PersistenceError extends Error {
 constructor(message,status=422,code='VALIDATION_ERROR'){super(message);this.status=status;this.code=code;}
}
export function assertInput(condition,message,status=422,code='VALIDATION_ERROR'){if(!condition)throw new PersistenceError(message,status,code);}
