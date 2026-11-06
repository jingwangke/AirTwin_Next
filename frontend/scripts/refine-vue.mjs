import ts from 'typescript'
import fs from 'node:fs'
import path from 'node:path'
const file=path.resolve(process.argv[2]),old=fs.readFileSync(file,'utf8'),source=ts.createSourceFile(file,old,ts.ScriptTarget.Latest,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS),f=ts.factory
const attrs={className:'class',htmlFor:'for',tabIndex:'tabindex',readOnly:'readonly',autoFocus:'autofocus',autoComplete:'autocomplete',maxLength:'maxlength',strokeWidth:'stroke-width',strokeLinecap:'stroke-linecap',strokeLinejoin:'stroke-linejoin',strokeDasharray:'stroke-dasharray',strokeDashoffset:'stroke-dashoffset',fillOpacity:'fill-opacity',strokeOpacity:'stroke-opacity',stopColor:'stop-color',stopOpacity:'stop-opacity',clipPath:'clip-path',textAnchor:'text-anchor',fontFamily:'font-family',fontSize:'font-size',fontWeight:'font-weight',dominantBaseline:'dominant-baseline',onMouseDown:'onMousedown',onMouseUp:'onMouseup',onMouseMove:'onMousemove',onMouseEnter:'onMouseenter',onMouseLeave:'onMouseleave',onKeyDown:'onKeydown',onKeyUp:'onKeyup'}
const result=ts.transform(source,[context=>{const visit=node=>{
 if(ts.isCallExpression(node)&&node.expression.getText(source)==='useMutation'&&ts.isCallExpression(node.arguments[0])){
  const arrow=node.arguments[0].arguments[0];let body=arrow.body;if(ts.isParenthesizedExpression(body))body=body.expression
  return f.updateCallExpression(node,node.expression,node.typeArguments,[ts.visitNode(body,visit)])
 }
 if(ts.isPropertyAssignment(node)&&node.name.getText(source)==='queryFn'&&ts.isArrowFunction(node.initializer)){
  const arrow=node.initializer
  return f.updatePropertyAssignment(node,node.name,f.updateArrowFunction(arrow,arrow.modifiers,arrow.typeParameters,arrow.parameters.map(p=>!p.type&&ts.isObjectBindingPattern(p.name)?f.updateParameterDeclaration(p,p.modifiers,p.dotDotDotToken,p.name,p.questionToken,f.createTypeLiteralNode(p.name.elements.map(e=>f.createPropertySignature(undefined,e.name.text,undefined,e.name.text==='signal'?f.createTypeReferenceNode('AbortSignal'):f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword)))),p.initializer):p),arrow.type,arrow.equalsGreaterThanToken,ts.visitNode(arrow.body,visit)))
 }
 if(ts.isJsxAttribute(node)&&/^[a-z]/.test(node.parent.parent.tagName.getText(source))){const name=node.name.getText(source);return f.updateJsxAttribute(node,f.createIdentifier(attrs[name]||name),ts.visitNode(node.initializer,visit))}
 return ts.visitEachChild(node,visit,context)
};return n=>ts.visitNode(n,visit)}]).transformed[0]
const next=ts.createPrinter().printFile(result)
console.log('*** Begin Patch\n*** Update File: '+file+'\n@@\n'+old.trimEnd().split(/\r?\n/).map(l=>'-'+l).join('\n')+'\n'+next.trimEnd().split('\n').map(l=>'+'+l).join('\n')+'\n*** End Patch')
