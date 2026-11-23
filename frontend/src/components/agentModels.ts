export interface AgentModel {id:string;provider:string;model:string;available:boolean}
export interface AgentModelBinding {id:string;provider:string;model:string}
export interface AgentModelCatalog {models:AgentModel[];defaultId:string}
export const agentModelLabel=(model:Pick<AgentModel,'provider'|'model'>)=>`${model.provider}${model.model?' · '+model.model:''}`;
