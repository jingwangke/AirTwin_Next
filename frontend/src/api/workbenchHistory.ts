import type { Job, Project, Scene } from './spring'

// Store navigation IDs only, never credentials, results or scene content.
const prefix='airtwin:last-calculation:v1'
function read(key:string):string|undefined {
  try {const value=localStorage.getItem(key);return value&&/^[A-Za-z0-9_-]{1,80}$/.test(value)?value:undefined}
  catch{return undefined}
}
export function initialProject(projects:readonly Project[]):string|undefined {
  const owner=projects[0]?.owner_id
  const saved=owner==null?undefined:read(`${prefix}:${owner}:project`)
  return projects.find(p=>p.id===saved)?.id??projects[0]?.id
}
export function rememberCalculation(owner:number|undefined,project:string,job:string) {
  if(owner==null)return
  try {localStorage.setItem(`${prefix}:${owner}:${project}`,job);localStorage.setItem(`${prefix}:${owner}:project`,project)}catch{/* Storage is optional. */}
}
export function initialCalculation(owner:number|undefined,project:string,jobs:readonly Job[],scenes:readonly Scene[]):Job|undefined {
  const saved=owner==null?undefined:read(`${prefix}:${owner}:${project}`)
  const accessible=jobs.filter(job=>job.scene_id&&job.scene_version&&scenes.some(scene=>scene.id===job.scene_id))
  return accessible.find(job=>job.id===saved)??accessible[0]
}
