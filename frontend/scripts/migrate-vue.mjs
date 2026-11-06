// One-time, symbol-aware migration. Emits apply_patch text; never writes source files.
import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
const root=path.resolve('src')
const files=fs.readdirSync(root,{recursive:true}).filter(f=>/\.tsx?$/.test(f)).map(f=>path.join(root,f))
const program=ts.createProgram(files,{jsx:ts.JsxEmit.Preserve,target:ts.ScriptTarget.ES2022,moduleResolution:ts.ModuleResolutionKind.Bundler,allowSyntheticDefaultImports:true})
const checker=program.getTypeChecker(),factory=ts.factory,printer=ts.createPrinter()
const file=path.resolve(process.argv[2]),source=program.getSourceFile(file)
if(!source)throw Error(file)
const parseExpr=s=>{const result=ts.createSourceFile('expression.ts',`const __x=${s}`,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX).statements[0].declarationList.declarations[0].initializer;const clean=n=>{ts.setTextRange(n,{pos:-1,end:-1});ts.forEachChild(n,clean)};clean(result);return result}
const print=n=>printer.printNode(ts.EmitHint.Unspecified,n,source)
const refs=new Map(),props=new Map(),setters=new Map()
const sym=n=>n?.parent&&ts.isShorthandPropertyAssignment(n.parent)?checker.getShorthandAssignmentValueSymbol(n.parent):checker.getSymbolAtLocation(n)
let componentDepth=0
function component(node){return ts.isFunctionDeclaration(node)&&node.name&&/^[A-Z]/.test(node.name.text)&&node.body&&node.body.getText(source).includes('<')}
function collect(node){
  if(component(node)){
    const param=node.parameters[0]
    if(param&&ts.isObjectBindingPattern(param.name))for(const e of param.name.elements)props.set(sym(e.name),{name:e.propertyName?.getText(source)||e.name.getText(source),fallback:e.initializer})
    for(const st of node.body.statements)if(ts.isVariableStatement(st))for(const d of st.declarationList.declarations){
      const init=d.initializer,call=init&&ts.isCallExpression(init)?init.expression.getText(source):''
      if(call==='useState'){
        const [value,set]=d.name.elements, name=ts.isOmittedExpression(value)?`unused${d.pos}`:value.name.text
        if(!ts.isOmittedExpression(value))refs.set(sym(value.name),true)
        setters.set(sym(set.name),{name,init})
      }else if(ts.isIdentifier(d.name)&&init){
        if(['useRef','useMemo','useConsoleStore'].includes(call))refs.set(sym(d.name),true)
        else if(!['useQuery','useMutation','useInfiniteQuery','useQueryClient','useId','useNavigate','useParams','useResults','useEvidence','useJobEvents'].includes(call)&&!ts.isArrowFunction(init)&&!ts.isFunctionExpression(init)&&!ts.isNewExpression(init))refs.set(sym(d.name),true)
        else if(call==='useJobEvents')refs.set(sym(d.name),true)
      }
    }
  }
  ts.forEachChild(node,collect)
}
collect(source)
const transformer=context=>{
 const visit=node=>{
  if(ts.isImportDeclaration(node)){
    const mod=node.moduleSpecifier.text
    if(['react','react-dom'].includes(mod))return undefined
    if(mod==='lucide-react')return factory.updateImportDeclaration(node,node.modifiers,node.importClause,factory.createStringLiteral('lucide-vue-next'),undefined)
    if(mod==='@tanstack/react-query')return factory.updateImportDeclaration(node,node.modifiers,node.importClause,factory.createStringLiteral('@tanstack/vue-query'),undefined)
    if(mod==='react-router-dom')return factory.updateImportDeclaration(node,node.modifiers,factory.createImportClause(false,undefined,factory.createNamedImports([factory.createImportSpecifier(false,undefined,factory.createIdentifier('useRoute')),factory.createImportSpecifier(false,undefined,factory.createIdentifier('useRouter'))])),factory.createStringLiteral('vue-router'),undefined)
  }
  if(component(node)){
    const param=node.parameters[0], names=param&&ts.isObjectBindingPattern(param.name)?param.name.elements.map(e=>e.propertyName?.getText(source)||e.name.getText(source)):[]
    const propType=param?.type?ts.visitNode(param.type,visit):factory.createTypeLiteralNode([])
    const statements=[];let render=false;const renderStatements=[]
    for(const st of node.body.statements){
      if(ts.isReturnStatement(st)||ts.isIfStatement(st)&&st.getText(source).includes('return'))render=true
      const transformed=ts.visitNode(st,visit)
      if(transformed)(render?renderStatements:statements).push(...(Array.isArray(transformed)?transformed:[transformed]))
    }
    statements.push(factory.createReturnStatement(factory.createArrowFunction(undefined,undefined,[],undefined,undefined,factory.createBlock(renderStatements,true))))
    const setup=factory.createArrowFunction(undefined,undefined,[factory.createParameterDeclaration(undefined,undefined,'props',undefined,propType),factory.createParameterDeclaration(undefined,undefined,factory.createObjectBindingPattern([factory.createBindingElement(undefined,undefined,'slots')]))],undefined,undefined,factory.createBlock(statements,true))
    const value=factory.createCallExpression(factory.createIdentifier('defineComponent'),undefined,[setup,factory.createObjectLiteralExpression([factory.createPropertyAssignment('name',factory.createStringLiteral(node.name.text)),factory.createPropertyAssignment('props',factory.createArrayLiteralExpression(names.filter(n=>n!=='children').map(n=>factory.createStringLiteral(n)))),factory.createPropertyAssignment('inheritAttrs',factory.createFalse())])])
    const exported=node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword),def=node.modifiers?.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword)
    const declaration=factory.createVariableStatement(exported&&!def?[factory.createModifier(ts.SyntaxKind.ExportKeyword)]:undefined,factory.createVariableDeclarationList([factory.createVariableDeclaration(node.name,undefined,undefined,value)],ts.NodeFlags.Const))
    return def?[declaration,factory.createExportAssignment(undefined,false,node.name)]:declaration
  }
  if(ts.isVariableDeclaration(node)&&node.initializer&&ts.isCallExpression(node.initializer)&&node.initializer.expression.getText(source)==='useState'){
    const set=node.name.elements[1],info=setters.get(sym(set.name));if(!info)return ts.visitEachChild(node,visit,context)
    const init=info.init,initial=init.arguments[0]||factory.createIdentifier('undefined')
    const value=factory.createCallExpression(factory.createIdentifier('shallowRef'),init.typeArguments,[ts.visitNode(initial,visit)])
    const valueDecl=factory.createVariableDeclaration(info.name,undefined,undefined,value)
    const setDecl=factory.createVariableDeclaration(set.name,undefined,undefined,parseExpr(`(next: typeof ${info.name}.value | ((previous: typeof ${info.name}.value) => typeof ${info.name}.value)) => { ${info.name}.value = typeof next === 'function' ? (next as (previous: typeof ${info.name}.value) => typeof ${info.name}.value)(${info.name}.value) : next }`))
    return [valueDecl,setDecl]
  }
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&refs.has(sym(node.name))&&node.initializer){
    const init=node.initializer,call=ts.isCallExpression(init)?init.expression.getText(source):''
    let value
    if(call==='useRef')value=factory.createCallExpression(factory.createIdentifier('shallowRef'),init.typeArguments?.map(t=>factory.createUnionTypeNode([t,factory.createLiteralTypeNode(factory.createNull())])),init.arguments.map(a=>ts.visitNode(a,visit)))
    else if(call==='useMemo')value=factory.createCallExpression(factory.createIdentifier('computed'),undefined,[ts.visitNode(init.arguments[0],visit)])
    else if(call==='useConsoleStore')value=ts.visitEachChild(init,visit,context)
    else if(call==='useJobEvents')value=factory.updateCallExpression(init,init.expression,init.typeArguments,init.arguments.map(a=>factory.createArrowFunction(undefined,undefined,[],undefined,undefined,ts.visitNode(a,visit))))
    else value=factory.createCallExpression(factory.createIdentifier('computed'),undefined,[factory.createArrowFunction(undefined,undefined,[],undefined,undefined,ts.visitNode(init,visit))])
    return factory.updateVariableDeclaration(node,node.name,node.exclamationToken,undefined,value)
  }
  if(ts.isCallExpression(node)){
    const name=node.expression.getText(source)
    if(name==='useEffect')return factory.createCallExpression(factory.createIdentifier('watchLifecycle'),undefined,[ts.visitNode(node.arguments[0],visit),factory.createArrowFunction(undefined,undefined,[],undefined,undefined,ts.visitNode(node.arguments[1]||factory.createArrayLiteralExpression([]),visit))])
    if(['useQuery','useMutation','useInfiniteQuery'].includes(name))return factory.createCallExpression(factory.createIdentifier('reactive'),undefined,[factory.updateCallExpression(node,node.expression,node.typeArguments,[factory.createCallExpression(factory.createIdentifier('computed'),undefined,[factory.createArrowFunction(undefined,undefined,[],undefined,undefined,ts.visitNode(node.arguments[0],visit))])])])
    if(name==='useNavigate')return parseExpr('useRouter().push')
    if(name==='useParams')return parseExpr('useRoute().params as Record<string,string>')
    if(name==='createPortal')return factory.createCallExpression(factory.createIdentifier('h'),undefined,[factory.createIdentifier('Teleport'),factory.createObjectLiteralExpression([factory.createPropertyAssignment('to',ts.visitNode(node.arguments[1],visit))]),ts.visitNode(node.arguments[0],visit)])
    if(name==='lazy')return factory.createCallExpression(factory.createIdentifier('defineAsyncComponent'),undefined,node.arguments.map(a=>ts.visitNode(a,visit)))
  }
  if(ts.isPropertyAccessExpression(node)&&node.name.text==='current'&&refs.has(sym(node.expression)))return factory.createPropertyAccessExpression(node.expression,'value')
  if(ts.isTypeReferenceNode(node)&&node.typeName.getText(source)==='ReactNode')return factory.createTypeReferenceNode('VNodeChild')
  if(ts.isTypeReferenceNode(node)&&node.typeName.getText(source)==='KeyboardEvent'&&node.typeArguments)return factory.createTypeReferenceNode('KeyboardEvent')
  if(ts.isShorthandPropertyAssignment(node)&&(refs.has(sym(node.name))||props.has(sym(node.name))))return factory.createPropertyAssignment(node.name,visit(node.name))
  if(ts.isJsxAttribute(node)){
    let name=node.name.getText(source)
    if(name==='className')name='class'
    if(name==='htmlFor')name='for'
    if(name==='ref')return factory.updateJsxAttribute(node,factory.createIdentifier(name),node.initializer)
    if(name==='onChange'&&node.parent.parent.tagName?.getText(source)==='input'&&!node.parent.properties.some(p=>p.name?.getText(source)==='type'&&p.initializer?.getText(source)==='"file"'))name='onInput'
    return factory.updateJsxAttribute(node,factory.createIdentifier(name),ts.visitNode(node.initializer,visit))
  }
  if(ts.isArrowFunction(node)&&node.parameters.some(p=>!p.type&&['e','event'].includes(p.name.getText(source))))return factory.updateArrowFunction(node,node.modifiers,node.typeParameters,node.parameters.map(p=>!p.type&&['e','event'].includes(p.name.getText(source))?factory.updateParameterDeclaration(p,p.modifiers,p.dotDotDotToken,p.name,p.questionToken,factory.createKeywordTypeNode(ts.SyntaxKind.AnyKeyword),p.initializer):p),node.type,node.equalsGreaterThanToken,ts.visitNode(node.body,visit))
  if(ts.isIdentifier(node)){
    const parent=node.parent
    if(parent&&(ts.isPropertyAccessExpression(parent)&&parent.name===node||ts.isPropertyAssignment(parent)&&parent.name===node||ts.isBindingElement(parent)&&parent.name===node||ts.isVariableDeclaration(parent)&&parent.name===node||ts.isParameter(parent)||ts.isImportSpecifier(parent)||ts.isJsxAttribute(parent)))return node
    const p=props.get(sym(node))
    if(p){if(p.name==='children')return parseExpr('slots.default?.()');const access=factory.createPropertyAccessExpression(factory.createIdentifier('props'),p.name);return p.fallback?factory.createParenthesizedExpression(factory.createBinaryExpression(access,ts.SyntaxKind.QuestionQuestionToken,ts.visitNode(p.fallback,visit))):access}
    if(refs.has(sym(node)))return factory.createPropertyAccessExpression(node,'value')
  }
  return ts.visitEachChild(node,visit,context)
 }
 return n=>ts.visitNode(n,visit)
}
const transformed=ts.transform(source,[transformer]).transformed[0]
let output=printer.printFile(transformed)
const relative=path.relative(path.dirname(file),path.join(root,'composables/lifecycle')).replaceAll('\\','/')
output=`import { defineComponent, shallowRef, computed, reactive, defineAsyncComponent, Suspense, Teleport, h, useId, type VNodeChild } from 'vue'\nimport { watchLifecycle } from '${relative.startsWith('.')?relative:'./'+relative}'\n`+output
// Vue Suspense uses a fallback slot; the async component supplies its own loading UI.
output=output.replace(/<Suspense fallback=\{<div class="scene-message">正在加载三维引擎…<\/div>\}>/g,'<Suspense>')
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n'+source.text.trimEnd().split(/\r?\n/).map(x=>'-'+x).join('\n')+'\n'+output.trimEnd().split('\n').map(x=>'+'+x).join('\n')+'\n*** End Patch')
