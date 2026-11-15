"""Conservative cellwise radio lookup from one immutable completed radio task."""
import bisect
import math
from radio_limits import LIMITS


class RadioGrid:
    def __init__(self,dependency,snapshot,job_id,activity=None):
        if not isinstance(dependency,dict) or dependency.get("jobId")!=job_id:
            raise ValueError("Missing or mismatched server-provided radio dependency")
        result=dependency.get("result",{})
        if (result.get("sceneId"),result.get("sceneVersion"),result.get("sceneSha256")) != (
                snapshot["id"],snapshot["version"],snapshot["content_sha256"]):
            raise ValueError("Radio dependency belongs to a different scene revision")
        if result.get("engine")!="sionna-rt-2.0.1-cpu":
            raise ValueError("Unsupported source radio engine")
        self.step=result.get("gridResolutionM")
        if not isinstance(self.step,(int,float)) or not math.isfinite(self.step) or self.step<=0:
            raise ValueError("Invalid source radio grid resolution")
        self.layers={}
        self.xs=self.ys=None
        layers=result.get("layers",[])
        if not 1<=len(layers)<=5:
            raise ValueError("Invalid source radio layers")
        total=0
        for layer in layers:
            centers=layer.get("cellCenters",[])
            values=layer.get("sinrDb",[])
            if activity is not None:
                from radio_activity import scenario_sinr
                values=scenario_sinr(result,layer,activity)
            height=layer.get("heightM")
            if not isinstance(height,(int,float)) or not math.isfinite(height) or height in self.layers:
                raise ValueError("Invalid/duplicate radio altitude")
            if len(centers)!=len(values) or not centers:
                raise ValueError("Radio coordinates and values have different sizes")
            sources=layer.get("sampleSource")
            if sources is not None:
                allowed=(1,4,5,6) if result.get("radioLayerSchemaVersion")==5 else (0,1,2,3)
                if not isinstance(sources,list) or len(sources)!=len(values) or any(type(s) is not int or s not in allowed for s in sources):
                    raise ValueError("Invalid radio sample provenance")
                # Planning consumes only genuine outdoor RT samples in both schemas.
                values=[value if source==1 else None for source,value in zip(sources,values)]
            elif result.get("radioLayerSchemaVersion") in (4,5):
                raise ValueError("Missing radio sample provenance")
            total+=len(centers)
            if total>LIMITS["maxCells"]: raise ValueError("Source radio map is too large")
            cells={}
            for xyz,value in zip(centers,values):
                if len(xyz)!=3 or not all(isinstance(x,(int,float)) and math.isfinite(x) for x in xyz) or abs(xyz[2]-height)>1e-5:
                    raise ValueError("Invalid radio cell center")
                if value is not None and (isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value)):
                    raise ValueError("Invalid radio SINR")
                key=(xyz[0],xyz[1])
                if key in cells: raise ValueError("Duplicate radio cell center")
                cells[key]=value
            xs,ys=sorted({x for x,y in cells}),sorted({y for x,y in cells})
            if len(xs)*len(ys)!=len(cells): raise ValueError("Incomplete rectangular radio grid")
            for axis in (xs,ys):
                if any(abs(b-a-self.step)>1e-4 for a,b in zip(axis,axis[1:])):
                    raise ValueError("Irregular radio grid")
            if self.xs is not None and (xs!=self.xs or ys!=self.ys):
                raise ValueError("Radio layers use different coordinates")
            self.xs,self.ys=xs,ys
            self.layers[height]=cells
        self.heights=sorted(self.layers)
        self.boundaries=tuple([center+self.step/2 for center in axis[:-1]] for axis in (self.xs,self.ys))

    def axis_indices(self,axis,value):
        if value<axis[0]-self.step/2-1e-7 or value>axis[-1]+self.step/2+1e-7:
            return []
        location=(value-(axis[0]-self.step/2))/self.step
        index=math.floor(location)
        indices={min(max(index,0),len(axis)-1)}
        if abs(location-round(location))<1e-7 and 0<round(location)<len(axis):
            indices.add(round(location)-1)
        return [axis[i] for i in indices]

    def value(self,point):
        x,y,z=point
        if z<self.heights[0]-1e-7 or z>self.heights[-1]+1e-7: return None
        nearest=min(self.heights,key=lambda h:abs(h-z))
        if abs(nearest-z)<1e-7: heights=[nearest]
        else:
            index=bisect.bisect_left(self.heights,z)
            heights=self.heights[index-1:index+1]
        xs,ys=self.axis_indices(self.xs,x),self.axis_indices(self.ys,y)
        if not xs or not ys: return None
        values=[self.layers[h][(a,b)] for h in heights for a in xs for b in ys]
        return None if any(v is None for v in values) else min(values)


    def edge_minimum(self,a,b):
        # Split at every crossed spatial boundary; never skip weak/null cells.
        cuts={0.,1.}
        for dim,boundaries in enumerate(self.boundaries):
            if a[dim]!=b[dim]:
                lo,hi=sorted((a[dim],b[dim]))
                for boundary in boundaries[bisect.bisect_right(boundaries,lo):bisect.bisect_left(boundaries,hi)]:
                    ratio=(boundary-a[dim])/(b[dim]-a[dim])
                    if 0<ratio<1: cuts.add(ratio)
        if a[2]!=b[2]:
            for height in self.heights:
                ratio=(height-a[2])/(b[2]-a[2])
                if 0<ratio<1: cuts.add(ratio)
        ordered=sorted(cuts)
        cuts.update((a+b)/2 for a,b in zip(ordered,ordered[1:]))
        values=[self.value(tuple(x+(y-x)*t for x,y in zip(a,b))) for t in cuts]
        return None if any(v is None for v in values) else min(values)


class ScheduledRadio:
    """Bounded piecewise-constant activity; both sides of switches are checked."""
    def __init__(self,dependency,snapshot,job_id,schedule,horizon,dt):
        if not isinstance(schedule,list) or not 1<=len(schedule)<=16:
            raise ValueError("sectorActivitySchedule must contain 1 to 16 entries")
        self.starts=[];self.grids=[];self.horizon=horizon
        for entry in schedule:
            if not isinstance(entry,dict) or set(entry)!={"startSeconds","factors"}:
                raise ValueError("Schedule entry requires exactly startSeconds and factors")
            start=entry["startSeconds"]
            if isinstance(start,bool) or not isinstance(start,(int,float)) or not math.isfinite(start) or not 0<=start<horizon:
                raise ValueError("Schedule start must lie in [0, maxDurationSeconds)")
            if abs(start/dt-round(start/dt))>1e-7:
                raise ValueError("Schedule start must be a multiple of timeStepSeconds")
            if (not self.starts and start!=0) or (self.starts and start<=self.starts[-1]):
                raise ValueError("Schedule must start at zero and be strictly ordered")
            # None must not silently select the source SINR in a schedule.
            if not isinstance(entry["factors"],list): raise ValueError("Schedule factors must be a list")
            self.starts.append(round(start/dt)*dt)
            self.grids.append(RadioGrid(dependency,snapshot,job_id,entry["factors"]))
        self.heights=self.grids[0].heights

    def timed_minimum(self,a,b,t0,t1):
        epsilon=1e-7
        if t0 < -epsilon or t1<t0-epsilon or t1>self.horizon+epsilon: return None
        t0=max(0.,min(self.horizon,t0));t1=max(t0,min(self.horizon,t1))
        values=[]
        for index,grid in enumerate(self.grids):
            end=self.starts[index+1] if index+1<len(self.starts) else self.horizon
            first,last=max(t0,self.starts[index]),min(t1,end)
            if first>last+epsilon: continue
            if first>last: first=last=(first+last)/2
            def point(t):
                ratio=0. if t1==t0 else max(0.,min(1.,(t-t0)/(t1-t0)))
                return tuple(x+(y-x)*ratio for x,y in zip(a,b))
            value=grid.edge_minimum(point(first),point(last))
            if value is None: return None
            values.append(value)
        return min(values) if values else None

    def earliest_hold_slot(self,point,threshold,dt):
        """Necessary goal-holding bound, not a claim of route feasibility."""
        last_bad=-1
        for index,grid in enumerate(self.grids):
            value=grid.value(point)
            if value is None or value<threshold: last_bad=index
        if last_bad==len(self.grids)-1: return None
        if last_bad<0: return 0
        # A switch instant still belongs to the preceding bad interval under
        # our conservative two-sided rule, so use the next discrete time slot.
        slot=math.floor(self.starts[last_bad+1]/dt+1e-7)+1
        return slot if slot*dt<=self.horizon+1e-7 else None

