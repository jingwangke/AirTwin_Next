export const operation = {
  submit: 'airtwin:job:submit',
  replan: 'airtwin:job:replan',
  export: 'airtwin:job:export',
  deleteRecord: 'airtwin:job:delete',
  deleteProject: 'airtwin:project:delete',
} as const

export function canOperate(grants: readonly string[] | undefined, permission: typeof operation[keyof typeof operation]) {
  return grants?.includes('*:*:*') === true || grants?.includes(permission) === true
}
