declare module "@bastani/workflows" {
  export function defineWorkflow(name: string): any;
  export function runWorkflow(definition: any, options?: any): Promise<any>;
  export function createRegistry(): any;
  export type WorkflowOptions = any;
  export type WorkflowTaskResult = any;
}
