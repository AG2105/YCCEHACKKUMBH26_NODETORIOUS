import {moduleTerminal} from './config.js';
import {validateContract} from '../../contracts/validator.js';
export function deriveStatus(slots,cancelled=false){if(cancelled)return 'CANCELLED';if(slots.some(s=>!moduleTerminal(s.status)))return 'RUNNING';if(slots.every(s=>s.status==='COMPLETED'))return 'COMPLETED';return slots.some(s=>s.status==='COMPLETED')?'PARTIALLY_COMPLETED':'FAILED';}
export function progressOf(slots){const total=slots.reduce((s,m)=>s+m.weight,0)||1;return {progress:Math.round(100*slots.reduce((s,m)=>s+m.weight*(moduleTerminal(m.status)?1:(m.progress??0)/100),0)/total),successfulCoverage:Math.round(100*slots.filter(s=>s.status==='COMPLETED').reduce((sum,s)=>sum+s.weight,0)/total)};}
export class ExecutionFailure extends Error{constructor(code='MODULE_FAILED',retryable=false){super('Module execution failed');this.code=validateContract('ErrorCode',code).valid?code:'MODULE_FAILED';this.retryable=retryable===true;}}
