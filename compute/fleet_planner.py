"""Bounded 3D-time CBS-style planner, with immutable radio input and no globals.

The original continuous conflict predicate/trajectory-constraint branching is
retained. This is not a port of the original dynamic load/replanning controller.
"""
import heapq
import itertools
import math
import re
from collections import defaultdict
from functools import lru_cache
from shapely import constrained_delaunay_triangles
from shapely.geometry import LineString, Point, box, shape
from shapely.strtree import STRtree
from fleet_geometry import conflict_interval, first_conflict, segments
from fleet_radio import RadioGrid, ScheduledRadio

OPTIONS={"radioJobId","tasks","gridResolutionM","altitudeLayersM","timeStepSeconds",
         "speedMps","climbSpeedMps","descentSpeedMps","safetyMarginM",
         "horizontalSeparationM","verticalSeparationM","minSinrDb","communicationWeight",
         "maxDurationSeconds","maxCbsNodes","maxLowLevelExpansions","noFlyZones","sectorActivityFactors","sectorActivitySchedule","unassignedWaypoints","operationalBoundary","presenceMode","centeredGrid","riskZones","replanContext","autoDepotHeightM"}


def number(value,name,low,high):
    if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or not low<=value<=high:
        raise ValueError(f"{name} must be a finite number in [{low}, {high}]")
    return float(value)


def configuration(document,options):
    if set(options)-OPTIONS: raise ValueError("Unsupported fleet options: "+", ".join(sorted(set(options)-OPTIONS)))
    if not isinstance(options.get("radioJobId"),str): raise ValueError("radioJobId is required")
    if "sectorActivityFactors" in options and not isinstance(options["sectorActivityFactors"],list):
        raise ValueError("sectorActivityFactors must be an explicit list")
    if "sectorActivitySchedule" in options and "sectorActivityFactors" in options:
        raise ValueError("Specify a schedule or fixed activity factors, not both")
    rules={"gridResolutionM":(10,2,100),"timeStepSeconds":(1,.5,10),"speedMps":(10,.1,100),
           "climbSpeedMps":(3,.1,10),"descentSpeedMps":(3,.1,10),"safetyMarginM":(2,0,100),
           "horizontalSeparationM":(5,.1,100),"verticalSeparationM":(3,.1,100),
           "minSinrDb":(-8,-50,100),"communicationWeight":(0,0,100),
           "maxDurationSeconds":(120,1,600),"maxCbsNodes":(80,1,200),"maxLowLevelExpansions":(30000,1,100000)}
    config={key:number(options.get(key,default),key,low,high) for key,(default,low,high) in rules.items()}
    mode=options.get("presenceMode","continuous")
    if mode not in ("continuous","mission-active"):
        raise ValueError("Unsupported UAV presenceMode")
    config["presenceMode"]=mode
    for key in ("maxCbsNodes","maxLowLevelExpansions"):
        if not config[key].is_integer(): raise ValueError(f"{key} must be an integer")
        config[key]=int(config[key])
    slots=config["maxDurationSeconds"]/config["timeStepSeconds"]
    if abs(slots-round(slots))>1e-7 or slots<1: raise ValueError("maxDurationSeconds must be a positive multiple of timeStepSeconds")
    config["maxSlots"]=int(round(slots))
    layers=options.get("altitudeLayersM")
    if not isinstance(layers,list) or not 1<=len(layers)<=8: raise ValueError("altitudeLayersM must contain 1 to 8 explicit heights")
    layers=[number(z,"altitude",.1,document["bounds"]["maxAltitudeM"]) for z in layers]
    if len(set(layers))!=len(layers): raise ValueError("Duplicate altitude layer")
    config["altitudeLayersM"]=sorted(layers)
    bounds=document["bounds"]
    cells=(math.floor(bounds["widthM"]/config["gridResolutionM"])+1)*(math.floor(bounds["lengthM"]/config["gridResolutionM"])+1)*len(layers)
    if cells>100000: raise ValueError("Fleet spatial grid exceeds 100000 nodes")
    tasks=options.get("tasks")
    auto="autoDepotHeightM" in options
    if auto:
        altitude=number(options["autoDepotHeightM"],"autoDepotHeightM",.1,bounds["maxAltitudeM"])
        if altitude not in layers or mode!="mission-active" or "sectorActivitySchedule" in options or "replanContext" in options:
            raise ValueError("自动基地须使用静态无线图、有效的规划高度层和巡检飞行模式")
        if not isinstance(options.get("unassignedWaypoints"),list) or not 1<=len(options["unassignedWaypoints"])<=32:
            raise ValueError("自动基地需要 1–32 个待分配巡检点")
    if not isinstance(tasks,list) or not 1<=len(tasks)<=8: raise ValueError("tasks must contain 1 to 8 UAV tasks")
    normalized=[]; ids=set()
    for task in tasks:
        required={"uavId"} if auto else {"uavId","start","goal"}
        allowed={"uavId","earliestDepartureSeconds","latestArrivalSeconds"} if auto else required|{"waypoints","earliestDepartureSeconds","latestArrivalSeconds"}
        if not isinstance(task,dict) or not required<=set(task) or set(task)-allowed:
            raise ValueError("Each task requires uavId, start, goal and optional ordered waypoints")
        uid=task["uavId"]
        if not isinstance(uid,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}",uid) or uid in ids: raise ValueError("Invalid or duplicate UAV id")
        ids.add(uid)
        item={"uavId":uid}
        for key,default in (("earliestDepartureSeconds",0),("latestArrivalSeconds",config["maxDurationSeconds"])):
            value=number(task.get(key,default),key,0,config["maxDurationSeconds"])
            if abs(value/config["timeStepSeconds"]-round(value/config["timeStepSeconds"]))>1e-7:
                raise ValueError(f"{key} must be a multiple of timeStepSeconds")
            item[key]=value
        if item["earliestDepartureSeconds"]>item["latestArrivalSeconds"]:
            raise ValueError("earliestDepartureSeconds must not exceed latestArrivalSeconds")
        for key in (() if auto else ("start","goal")):
            point=task[key]
            if not isinstance(point,list) or len(point)!=3: raise ValueError(f"{key} must be [x,y,z]")
            item[key]=tuple(number(v,key,0,limit) for v,limit in zip(point,(bounds["widthM"],bounds["lengthM"],bounds["maxAltitudeM"])))
        waypoints=task.get("waypoints",[])
        if not isinstance(waypoints,list) or len(waypoints)>8: raise ValueError("At most 8 ordered waypoints per UAV")
        item["waypoints"]=[]; waypoint_ids=set()
        for index,waypoint in enumerate(waypoints):
            if not isinstance(waypoint,dict) or "position" not in waypoint or set(waypoint)-{"id","position","dwellSeconds"}:
                raise ValueError("Waypoint requires position, optional id and dwellSeconds")
            wid=waypoint.get("id",f"P{index+1}")
            if not isinstance(wid,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}",wid) or wid in waypoint_ids: raise ValueError("Invalid or duplicate waypoint id")
            waypoint_ids.add(wid)
            point=waypoint["position"]
            if not isinstance(point,list) or len(point)!=3: raise ValueError("Waypoint position must be [x,y,z]")
            position=tuple(number(v,"waypoint",0,limit) for v,limit in zip(point,(bounds["widthM"],bounds["lengthM"],bounds["maxAltitudeM"])))
            dwell=number(waypoint.get("dwellSeconds",0),"dwellSeconds",0,120)
            if abs(dwell/config["timeStepSeconds"]-round(dwell/config["timeStepSeconds"]))>1e-7:
                raise ValueError("Waypoint dwellSeconds must be a multiple of timeStepSeconds")
            item["waypoints"].append({"id":wid,"position":position,"dwellSeconds":dwell})
        normalized.append(item)
    return config,normalized


class Environment:
    def __init__(self,document,buildings,options,config,radio):
        self.config,self.radio=config,radio
        bounds=document["bounds"]; margin=config["safetyMarginM"]
        if 2*margin>=min(bounds["widthM"],bounds["lengthM"],bounds["maxAltitudeM"]): raise ValueError("Safety margin leaves no flight volume")
        self.boundary=box(margin,margin,bounds["widthM"]-margin,bounds["lengthM"]-margin)
        if "operationalBoundary" in options:
            from shapely.geometry import Polygon
            ring=options["operationalBoundary"]
            if not isinstance(ring,list) or not 3<=len(ring)<=2000:
                raise ValueError("Operational boundary requires 3 to 2000 vertices")
            for point in ring:
                if not isinstance(point,list) or len(point)!=2:
                    raise ValueError("Operational boundary vertex requires XY")
                for value in point:
                    number(value,"boundary coordinate",-10000000,10000000)
            polygon=Polygon(ring)
            if not polygon.is_valid or polygon.is_empty or polygon.area<=0:
                raise ValueError("Operational boundary is invalid or self-intersecting")
            self.boundary=self.boundary.intersection(polygon.buffer(-margin))
            if self.boundary.is_empty:
                raise ValueError("Operational boundary leaves no flight volume")
        self.min_z,self.max_z=margin,bounds["maxAltitudeM"]-margin
        # Circumscribed polygon buffer keeps clearance conservative between arc vertices.
        radius=margin/math.cos(math.pi/64)
        self.obstacles=[(shape(b["geometry"]).buffer(radius,quad_segs=16),-margin,b["heightM"]+margin) for b in buildings]
        self.obstacle_labels=[f"建筑 {i+1} 的避障范围" for i in range(len(buildings))]
        zones=options.get("noFlyZones",[])
        if not isinstance(zones,list) or len(zones)>100: raise ValueError("noFlyZones must be a list of at most 100 cylinders")
        risks=options.get("riskZones",[])
        if not isinstance(risks,list) or len(risks)>100: raise ValueError("riskZones must be a list of at most 100 exclusion cylinders")
        for i,zone in enumerate([*zones,*risks]):
            if not isinstance(zone,dict) or set(zone)-{"xM","yM","radiusM","minAltitudeM","maxAltitudeM"}: raise ValueError("Invalid no-fly zone fields")
            x=number(zone.get("xM"),"no-fly x",0,bounds["widthM"])
            y=number(zone.get("yM"),"no-fly y",0,bounds["lengthM"])
            r=number(zone.get("radiusM"),"no-fly radius",.1,100000)
            low=number(zone.get("minAltitudeM",0),"no-fly floor",0,bounds["maxAltitudeM"])
            high=number(zone.get("maxAltitudeM",bounds["maxAltitudeM"]),"no-fly ceiling",0,bounds["maxAltitudeM"])
            if high<low: raise ValueError("No-fly ceiling must not be below floor")
            self.obstacles.append((Point(x,y).buffer((r+margin)/math.cos(math.pi/64),quad_segs=16),low-margin,high+margin))
            self.obstacle_labels.append(f"禁飞区 {i+1}" if i<len(zones) else f"风险区 {i-len(zones)+1}")
        self.obstacle_index=STRtree([footprint for footprint,low,high in self.obstacles])
        self.step=config["gridResolutionM"]; self.layers=config["altitudeLayersM"]
        centered=options.get("centeredGrid",False)
        if not isinstance(centered,bool): raise ValueError("centeredGrid must be boolean")
        self.offset=self.step/2 if centered else 0.
        if self.layers[0]<radio.heights[0] or self.layers[-1]>radio.heights[-1]: raise ValueError("Planning altitude layers lie outside the source Radio Map")
        self.nx=math.floor((bounds["widthM"]-self.offset)/self.step); self.ny=math.floor((bounds["lengthM"]-self.offset)/self.step)
        self.boundary_links=defaultdict(set)
        self.boundary_bins=defaultdict(list)
        if "operationalBoundary" in options:
            self._build_boundary_links()
        self.edge=lru_cache(maxsize=50000)(self._edge)
        self.geometry=lru_cache(maxsize=50000)(self._geometry)
        self.timed_edge=lru_cache(maxsize=50000)(self._timed_edge)

    def _build_boundary_links(self):
        # A uniform lattice can miss a narrow turn even though the buffered
        # polygon is connected. Shared triangle edges supply in-bounds
        # connectors without shrinking the safety buffer or changing the RF grid.
        faces=[]
        sides=defaultdict(int)
        for triangle in constrained_delaunay_triangles(self.boundary).geoms:
            vertices=list(triangle.exterior.coords)[:3]
            face=[tuple(sorted((vertices[i],vertices[(i+1)%3]))) for i in range(3)]
            faces.append(face)
            for side in face: sides[side]+=1
        portals={side:tuple((a+b)/2 for a,b in zip(*side)) for side,n in sides.items() if n==2}
        for face in faces:
            for a,b in itertools.permutations([portals[s] for s in face if s in portals],2):
                self.boundary_links[a].add(b)
        for point in sorted(set(portals.values())):
            self.boundary_links[point]
            self.boundary_bins[self._bin(point)].append(point)

    def _bin(self,point):
        return tuple(math.floor(value/self.step) for value in point[:2])

    def _geometry(self,a,b):
        if any(not self.min_z<=p[2]<=self.max_z for p in (a,b)): return False
        line=Point(a[:2]) if a[:2]==b[:2] else LineString([a[:2],b[:2]])
        if not self.boundary.covers(line): return False
        for index in self.obstacle_index.query(line):
            footprint,low,high=self.obstacles[int(index)]
            if a[2]==b[2]:
                if not low<=a[2]<=high: continue
                first,last=0.,1.
            else:
                t0,t1=(low-a[2])/(b[2]-a[2]),(high-a[2])/(b[2]-a[2])
                first,last=max(0.,min(t0,t1)),min(1.,max(t0,t1))
                if first>last: continue
            p=tuple(x+(y-x)*first for x,y in zip(a,b));q=tuple(x+(y-x)*last for x,y in zip(a,b))
            portion=Point(p[:2]) if p[:2]==q[:2] else LineString([p[:2],q[:2]])
            if footprint.intersects(portion): return False
        return True

    def point_obstruction(self,point):
        if not self.min_z<=point[2]<=self.max_z:
            return "超出允许高度 (boundary)"
        xy=Point(point[:2])
        if not self.boundary.covers(xy):
            return "超出作业边界或安全缓冲范围 (boundary)"
        for raw in self.obstacle_index.query(xy,predicate="intersects"):
            i=int(raw)
            _,low,high=self.obstacles[i]
            if low<=point[2]<=high:
                return f"位于{self.obstacle_labels[i]}内 (obstacle)"
        return None

    def _edge(self,a,b):
        if not self.geometry(a,b): return None
        value=self.radio.edge_minimum(a,b)
        return value if value is not None and value>=self.config["minSinrDb"] else None

    def _timed_edge(self,a,b,t0,t1):
        if not isinstance(self.radio,ScheduledRadio): return self.edge(a,b)
        if not self.geometry(a,b): return None
        value=self.radio.timed_minimum(a,b,t0,t1)
        return value if value is not None and value>=self.config["minSinrDb"] else None

    def neighbors(self,point,goal):
        result={point}
        ix,iy=round((point[0]-self.offset)/self.step),round((point[1]-self.offset)/self.step)
        on_grid=(abs(point[0]-ix*self.step-self.offset)<1e-7 and abs(point[1]-iy*self.step-self.offset)<1e-7 and point[2] in self.layers)
        if on_grid:
            for dx,dy in itertools.product((-1,0,1),repeat=2):
                if 0<=ix+dx<=self.nx and 0<=iy+dy<=self.ny: result.add(((ix+dx)*self.step+self.offset,(iy+dy)*self.step+self.offset,point[2]))
            layer=self.layers.index(point[2])
            for index in (layer-1,layer+1):
                if 0<=index<len(self.layers): result.add((point[0],point[1],self.layers[index]))
        else:
            # Exact start/goal coordinates are never silently snapped to the lattice.
            for dx,dy in itertools.product((-1,0,1),repeat=2):
                if 0<=ix+dx<=self.nx and 0<=iy+dy<=self.ny:
                    for z in sorted(self.layers,key=lambda z:abs(z-point[2]))[:2]:
                        result.add(((ix+dx)*self.step+self.offset,(iy+dy)*self.step+self.offset,z))
        if self.boundary_bins and point[2] in self.layers:
            bx,by=self._bin(point)
            xy=point[:2]
            if xy in self.boundary_links:
                result.update((*other,point[2]) for other in self.boundary_links[xy])
                layer=self.layers.index(point[2])
                for index in (layer-1,layer+1):
                    if 0<=index<len(self.layers): result.add((*xy,self.layers[index]))
            else:
                for dx,dy in itertools.product((-1,0,1),repeat=2):
                    for x,y in self.boundary_bins.get((bx+dx,by+dy),()):
                        if math.hypot(x-point[0],y-point[1])<=self.step:
                            result.add((x,y,point[2]))
        if math.hypot(point[0]-goal[0],point[1]-goal[1])<=2*self.step: result.add(goal)
        return sorted(result)


def duration(a,b,c):
    horizontal=math.hypot(b[0]-a[0],b[1]-a[1])/c["speedMps"]
    vertical=abs(b[2]-a[2])/(c["climbSpeedMps"] if b[2]>=a[2] else c["descentSpeedMps"])
    return max(horizontal,vertical)


def stagger_static_sorties(paths,tasks,c):
    """Try time shifts before spatial CBS; no route or visit is removed."""
    horizon=c["maxDurationSeconds"]
    dt=c["timeStepSeconds"]
    scheduled={}
    for task in sorted(tasks,key=lambda t:(t["earliestDepartureSeconds"],t["uavId"])):
        uid=task["uavId"]
        path=paths[uid]
        slack=task["latestArrivalSeconds"]-path["timesSeconds"][-1]
        for slot in range(math.floor(slack/dt+1e-7)+1):
            delay=slot*dt
            candidate={**path,"timesSeconds":[t+delay for t in path["timesSeconds"]],
                       "waypointVisits":[{**visit,"arrivalSeconds":visit["arrivalSeconds"]+delay,
                                          "departureSeconds":visit["departureSeconds"]+delay}
                                         for visit in path["waypointVisits"]],"cost":path["cost"]+delay}
            if all(first_conflict({uid:candidate,other:route},horizon,c["horizontalSeparationM"],
                                  c["verticalSeparationM"]) is None for other,route in scheduled.items()):
                scheduled[uid]=candidate
                break
        else:
            return None
    return scheduled


def low_level(task,env,c,constraints,budget):
    start,goal=task["start"],task["goal"]
    dt=c["timeStepSeconds"]; horizon=c["maxDurationSeconds"]
    checkpoints=[*task["waypoints"],{"position":goal,"dwellSeconds":0}]
    mission_active=c.get("presenceMode")=="mission-active"
    earliest_goal=(env.radio.earliest_hold_slot(goal,c["minSinrDb"],dt) if isinstance(env.radio,ScheduledRadio) and not mission_active else 0)
    if earliest_goal is None: return None
    def heuristic(point,phase,slot):
        targets=[point]+[x["position"] for x in checkpoints[phase:]]
        travel=sum(duration(a,b,c) for a,b in zip(targets,targets[1:]))+sum(x["dwellSeconds"] for x in checkpoints[phase:])
        return max(travel,(earliest_goal-slot)*dt)
    start_slot=round(task["earliestDepartureSeconds"]/dt) if mission_active else 0
    serial=itertools.count(); state=(start,start_slot,0)
    queue=[(heuristic(start,0,start_slot),next(serial),0.,state)]
    cost={state:0.}; parent={}; expanded=0
    # With time-independent constraints and a time-only objective, a later
    # visit to the same position/phase cannot improve reachability.
    static_search=not constraints and not isinstance(env.radio,ScheduledRadio) and c["communicationWeight"]==0 and (mission_active or task["earliestDepartureSeconds"]==0)
    earliest={(start,0):start_slot}
    furthest=0
    def forbidden(a,b,t0,t1):
        return any(conflict_interval((a,b,t0,t1),other,c["horizontalSeparationM"],c["verticalSeparationM"]) is not None for other in constraints)
    while queue:
        _,_,old,current=heapq.heappop(queue)
        if old!=cost.get(current): continue
        if static_search and current[1]!=earliest.get((current[0],current[2])): continue
        expanded+=1;budget[0]+=1
        if expanded>c["maxLowLevelExpansions"] or budget[0]>300000:
            raise ValueError("Fleet low-level search budget exhausted; no incomplete plan is returned")
        point,slot,phase=current
        furthest=max(furthest,phase)
        if slot*dt+heuristic(point,phase,slot)>task["latestArrivalSeconds"]+1e-7: continue
        target=checkpoints[phase]["position"]
        hold_end=slot*dt if mission_active else horizon
        if slot*dt>=task["earliestDepartureSeconds"] and point==goal and phase==len(checkpoints)-1 and not forbidden(point,point,slot*dt,hold_end) and env.timed_edge(point,point,slot*dt,hold_end) is not None:
            chain=[current]
            while chain[-1]!=state: chain.append(parent[chain[-1]])
            chain.reverse()
            points=[];times=[];visits=[]
            for p,t,stage in chain:
                if not points or p!=points[-1] or t*dt!=times[-1]: points.append(p);times.append(t*dt)
            for previous,next_state in zip(chain,chain[1:]):
                if next_state[2]>previous[2]:
                    waypoint=checkpoints[previous[2]]
                    visits.append({"id":waypoint["id"],"position":waypoint["position"],
                                   "arrivalSeconds":previous[1]*dt,"departureSeconds":next_state[1]*dt,"dwellSeconds":waypoint["dwellSeconds"]})
            return {"uavId":task["uavId"],"points":points,"timesSeconds":times,"waypointVisits":visits,"cost":old,"expandedNodes":expanded,"missionActiveOnly":mission_active}
        if slot*dt>=task["earliestDepartureSeconds"] and point==target and phase<len(checkpoints)-1:
            end=slot+round(checkpoints[phase]["dwellSeconds"]/dt)
            if end<=c["maxSlots"] and not forbidden(point,point,slot*dt,end*dt):
                sinr=env.timed_edge(point,point,slot*dt,end*dt)
                if sinr is not None:
                    penalty=max(0.,(5-sinr)/max(1.,5-c["minSinrDb"]))**2
                    candidate=old+(end-slot)*dt*(1+c["communicationWeight"]*penalty)
                    next_state=(point,end,phase+1)
                    if candidate<cost.get(next_state,math.inf):
                        if static_search and end>=earliest.get((point,phase+1),math.inf): continue
                        if static_search: earliest[(point,phase+1)]=end
                        cost[next_state]=candidate;parent[next_state]=current
                        heapq.heappush(queue,(candidate+heuristic(point,phase+1,end),next(serial),candidate,next_state))
        for other in env.neighbors(point,target):
            if slot*dt<task["earliestDepartureSeconds"] and other!=point: continue
            slots=max(1,math.ceil(duration(point,other,c)/dt-1e-10))
            end=slot+slots
            if end*dt>task["latestArrivalSeconds"]+1e-7 or forbidden(point,other,slot*dt,end*dt): continue
            sinr=env.timed_edge(point,other,slot*dt,end*dt)
            if sinr is None: continue
            penalty=max(0.,(5-sinr)/max(1.,5-c["minSinrDb"]))**2
            candidate=old+slots*dt*(1+c["communicationWeight"]*penalty)
            next_state=(other,end,phase)
            if candidate>=cost.get(next_state,math.inf): continue
            if static_search and end>=earliest.get((other,phase),math.inf): continue
            if static_search: earliest[(other,phase)]=end
            cost[next_state]=candidate;parent[next_state]=current
            heapq.heappush(queue,(candidate+heuristic(other,phase,end),next(serial),candidate,next_state))
    if not constraints:
        target=checkpoints[furthest].get("id","返航终点")
        raise ValueError(f'{task["uavId"]} 无法到达 {target}：当前网格、航程时限及避障/通信约束下未找到可行航段（已搜索 {expanded} 个状态；no feasible path）')
    return None


def select_simulated_depot(env, radio, waypoints, height):
    """Pick a covered, unobstructed RF cell near the inspection workload."""
    positions=[]
    for waypoint in waypoints:
        p=waypoint.get("position") if isinstance(waypoint,dict) else None
        if not isinstance(p,list) or len(p)!=3 or any(type(x) not in (int,float) or not math.isfinite(x) for x in p):
            raise ValueError("自动基地需要有效的巡检点坐标")
        positions.append(p)
    candidates=radio.layers[height]
    minimum=env.config["minSinrDb"]
    mx=sum(p[0] for p in positions)/len(positions)
    my=sum(p[1] for p in positions)/len(positions)
    ranked=sorted((xy for xy,v in candidates.items() if v is not None and v>=minimum),
                  key=lambda xy:((xy[0]-mx)**2+(xy[1]-my)**2,-candidates[xy],xy))
    # A covered cell must also have a usable first edge into the planning network.
    for xy in ranked:
        point=(*xy,height)
        if env.point_obstruction(point): continue
        if any(p!=point and env.edge(point,p) is not None for p in env.neighbors(point,point)):
            return point
    raise ValueError("未找到满足障碍、边界及 SINR 约束的仿真基地；可调整飞行高度或手动指定基地")


def plan_fleet(job,buildings,dependency,progress=lambda value:None):
    document,options=job["snapshot"]["document"],job["options"]
    c,tasks=configuration(document,options)
    scheduled="sectorActivitySchedule" in options
    radio=(ScheduledRadio(dependency,job["snapshot"],options["radioJobId"],options["sectorActivitySchedule"],c["maxDurationSeconds"],c["timeStepSeconds"])
           if scheduled else RadioGrid(dependency,job["snapshot"],options["radioJobId"],options.get("sectorActivityFactors")))
    env=Environment(document,buildings,options,c,radio)
    depot=None
    if "autoDepotHeightM" in options:
        altitude=options["autoDepotHeightM"]
        if altitude not in radio.layers: raise ValueError("无线图缺少自动基地所需的高度层")
        depot=select_simulated_depot(env,radio,options["unassignedWaypoints"],altitude)
        tasks=[{**task,"start":depot,"goal":depot} for task in tasks]
    assignment=None
    if "unassignedWaypoints" in options:
        from fleet_assignment import assign_waypoints
        tasks,assignment=assign_waypoints(tasks,options["unassignedWaypoints"],document["bounds"],c)
    horizon=c["maxDurationSeconds"]; h=c["horizontalSeparationM"];v=c["verticalSeparationM"]
    for task in tasks:
        locations=[("start","起点",task["start"]), *(("waypoint",p["id"],p["position"]) for p in task["waypoints"]), ("goal","终点",task["goal"])]
        for label,name,point in locations:
            prefix=f'{task["uavId"]} {label} violates constraints ({name})：'
            obstruction=env.point_obstruction(point)
            if obstruction: raise ValueError(f"{prefix}{obstruction}")
            if scheduled:
                release=task["earliestDepartureSeconds"] if c["presenceMode"]=="mission-active" else 0
                if label=="start" and env.timed_edge(point,point,release,release) is None:
                    raise ValueError(f"{prefix} 在出发时无有效无线覆盖或低于 SINR 门限 (radio)")
            else:
                value=radio.value(point)
                if value is None: raise ValueError(f"{prefix} 缺少有效无线样本 (radio)")
                if value<c["minSinrDb"]: raise ValueError(f"{prefix} SINR {value:.1f} dB 低于门限 {c['minSinrDb']:g} dB (radio)")
    for a,b in itertools.combinations(tasks,2):
        for key in ("start","goal"):
            if c["presenceMode"]=="continuous" and conflict_interval((a[key],a[key],0,horizon),(b[key],b[key],0,horizon),h,v):
                raise ValueError(f"UAV {key} positions violate required separation; shared depots need explicit scheduling")
    by_id={t["uavId"]:t for t in tasks};budget=[0]
    root={}; constraints={uid:frozenset() for uid in by_id}
    for i,task in enumerate(tasks):
        progress(20+int(20*i/len(tasks)))
        path=low_level(task,env,c,frozenset(),budget)
        if path is None: raise ValueError(f'{task["uavId"]} has no feasible path within the duration/grid bounds')
        root[task["uavId"]]=path
    if c["presenceMode"]=="mission-active" and not scheduled and "replanContext" not in options:
        root=stagger_static_sorties(root,tasks,c) or root
    serial=itertools.count()
    queue=[(sum(p["cost"] for p in root.values()),next(serial),constraints,root)]
    visited=set(); expanded=0
    while queue and expanded<c["maxCbsNodes"]:
        _,_,constraints,paths=heapq.heappop(queue);expanded+=1
        progress(40+int(50*expanded/c["maxCbsNodes"]))
        conflict=first_conflict(paths,horizon,h,v)
        if conflict is None:
            risks=[]
            # Independent final validation includes post-arrival holding until horizon.
            for path in paths.values():
                task=by_id[path["uavId"]]
                if path["timesSeconds"][-1]>task["latestArrivalSeconds"]+1e-7:
                    raise RuntimeError("Final fleet arrival window audit failed")
                if path["timesSeconds"][-1]<task["earliestDepartureSeconds"] or any(
                        visit["arrivalSeconds"]<task["earliestDepartureSeconds"] for visit in path["waypointVisits"]):
                    raise RuntimeError("Final fleet mission release audit failed")
                for a,b,t0,t1 in segments(path,horizon):
                    if t0<task["earliestDepartureSeconds"] and (a!=task["start"] or b!=task["start"]):
                        raise RuntimeError("Final fleet departure window audit failed")
                minimum=math.inf
                for a,b,t0,t1 in segments(path,horizon):
                    value=env.timed_edge(a,b,t0,t1)
                    if value is None or duration(a,b,c)>t1-t0+1e-7: raise RuntimeError("Final fleet geometry/radio/speed audit failed")
                    minimum=min(minimum,value)
                    if value-c["minSinrDb"]<3:
                        risks.append({"uavId":path["uavId"],"startSeconds":t0,"endSeconds":t1,
                                      "start":a,"end":b,"minSinrDb":value,"thresholdDb":c["minSinrDb"],
                                      "kind":"LOW_SINR_MARGIN"})
                path["minSinrDb"]=minimum
                path["arrivalSeconds"]=path["timesSeconds"][-1]
                path["timeWindow"]={key:task[key] for key in ("earliestDepartureSeconds","latestArrivalSeconds")}
            return {"engine":"bounded-3d-time-cbs-scheduled-radio-v1" if scheduled else "bounded-3d-time-cbs-static-radio-v1","paths":[paths[uid] for uid in sorted(paths)],
                    "radioJobId":options["radioJobId"],"radioSceneSha256":job["snapshot"]["content_sha256"],
                    "settings":c,"cbsExpandedNodes":expanded,"totalLowLevelExpandedNodes":budget[0],
                    "assignment":assignment,"autoDepot":depot,"taskAssignments":[{"uavId":t["uavId"],"start":t["start"],"goal":t["goal"],"waypoints":t["waypoints"]} for t in tasks],
                    "riskRecords":risks,"riskZones":options.get("riskZones",[]),"noFlyZones":options.get("noFlyZones",[]),
                    "replanContext":options.get("replanContext"),
                    "radioScenario":{"model":"scheduled-sector-activity-v1" if scheduled else ("fixed-sector-activity-v1" if options.get("sectorActivityFactors") is not None else "source-sinr"),
                                     "sectorActivityFactors":options.get("sectorActivityFactors"),"sectorActivitySchedule":options.get("sectorActivitySchedule")},
                    "continuousSeparationAuditPassed":True,"geometryAndRadioAuditPassed":True,
                    "limitations":["Prescribed cellwise radio scenario; no endogenous traffic/load evolution or throughput model",
                                   "UAVs exist only from scheduled release to return; no physical depot staging/takeoff/landing model" if c["presenceMode"]=="mission-active" else "All UAVs present at t=0 and hold at their goal until the fixed horizon",
                                   "Conservative trajectory-constraint branching; no completeness or global optimality guarantee",
                                   "No globally optimal assignment, shared-depot scheduling or online replanning",
                                   "No terrain, takeoff/landing or operational flight authorization"]}
        _,uid,vid,segment_u,segment_v=conflict
        for target,other in ((uid,segment_v),(vid,segment_u)):
            updated=dict(constraints);updated[target]=constraints[target]|{other}
            signature=tuple((key,tuple(sorted(value))) for key,value in sorted(updated.items()))
            if signature in visited: continue
            visited.add(signature)
            path=low_level(by_id[target],env,c,updated[target],budget)
            if path is None: continue
            replacement={**paths,target:path}
            heapq.heappush(queue,(sum(p["cost"] for p in replacement.values()),next(serial),updated,replacement))
    raise ValueError("CBS search exhausted its branches/node budget without a conflict-free plan")
