import { MathUtils, MOUSE, Vector3, type PerspectiveCamera } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Keep the original AirTwin camera feel while preserving the left-button pan shortcut. */
export function bindCampusNavigation(controls:OrbitControls,camera:PerspectiveCamera,canvas:HTMLCanvasElement) {
    controls.enableDamping=true;
    controls.dampingFactor=.08;
    controls.screenSpacePanning=true;
    controls.zoomToCursor=false;
    controls.mouseButtons.RIGHT=MOUSE.PAN;
    controls.mouseButtons.MIDDLE=MOUSE.PAN;
    const offset=new Vector3();
    const wheel=(event:WheelEvent)=>{
        event.preventDefault();
        // Take over only wheel input; OrbitControls still handles touch pinch.
        event.stopImmediatePropagation();
        offset.subVectors(camera.position,controls.target);
        const distance=offset.length();
        if(!Number.isFinite(distance)||distance<=.001)return;
        const units=event.deltaMode===1?16:event.deltaMode===2?canvas.clientHeight:1;
        const factor=Math.exp(MathUtils.clamp(event.deltaY*units,-240,240)*.00145);
        const next=MathUtils.clamp(distance*factor,controls.minDistance,controls.maxDistance);
        camera.position.copy(controls.target).addScaledVector(offset,next/distance);
        controls.update();
    };

    // A browser gesture or a window switch can take over a mouse drag before pointerup.
    let mousePointer:number|undefined;
    const cancel=()=>{
        if(mousePointer===undefined)return;
        const pointerId=mousePointer;
        mousePointer=undefined;
        canvas.dispatchEvent(new PointerEvent('pointercancel',{pointerType:'mouse',pointerId,isPrimary:true,bubbles:true}));
    };
    const begin=(event:PointerEvent)=>{
        if(event.pointerType!=='mouse')return;
        cancel(); // A new press also recovers a missing mouse release.
        mousePointer=event.pointerId;
    };
    const end=(event:PointerEvent)=>{if(event.pointerId===mousePointer)mousePointer=undefined;};
    const lost=(event:PointerEvent)=>{if(event.pointerId===mousePointer)cancel();};
    const releaseOutside=(event:PointerEvent)=>{if(event.pointerId===mousePointer&&event.buttons===0)cancel();};
    canvas.addEventListener('wheel',wheel,{passive:false,capture:true});
    canvas.addEventListener('pointerdown',begin,true);
    canvas.addEventListener('pointercancel',end,true);
    canvas.addEventListener('lostpointercapture',lost);
    const document=canvas.ownerDocument,window=document.defaultView;
    document.addEventListener('pointerup',end,true);
    document.addEventListener('pointermove',releaseOutside,true);
    window?.addEventListener('blur',cancel);
    return ()=>{
        canvas.removeEventListener('wheel',wheel,true);
        canvas.removeEventListener('pointerdown',begin,true);
        canvas.removeEventListener('pointercancel',end,true);
        canvas.removeEventListener('lostpointercapture',lost);
        document.removeEventListener('pointerup',end,true);
        document.removeEventListener('pointermove',releaseOutside,true);
        window?.removeEventListener('blur',cancel);
    };
}
