"""Continuous cylindrical separation, adapted from the original fleet planner.

No shared planner state. Touching the required separation is treated as conflict.
"""
import math


def below_interval(relative, velocity, threshold, duration):
    a = sum(v*v for v in velocity)
    b = 2*sum(x*v for x,v in zip(relative,velocity))
    c = sum(x*x for x in relative)-threshold*threshold
    if a <= 1e-12:
        return (0.,duration) if c <= 0 else None
    discriminant=b*b-4*a*c
    if discriminant < 0:
        return None
    root=math.sqrt(discriminant)
    low,high=max(0.,(-b-root)/(2*a)),min(duration,(-b+root)/(2*a))
    return (low,high) if low <= high+1e-9 else None


def conflict_interval(a, b, horizontal, vertical):
    """Segments are (start_xyz, end_xyz, start_seconds, end_seconds)."""
    p,q,t0,t1=a; r,s,u0,u1=b
    start,end=max(t0,u0),min(t1,u1)
    if end < start-1e-9:
        return None
    va=[(y-x)/(t1-t0) if t1>t0 else 0. for x,y in zip(p,q)]
    vb=[(y-x)/(u1-u0) if u1>u0 else 0. for x,y in zip(r,s)]
    relative=[p[i]+va[i]*(start-t0)-r[i]-vb[i]*(start-u0) for i in range(3)]
    velocity=[va[i]-vb[i] for i in range(3)]
    h=below_interval(relative[:2],velocity[:2],horizontal,end-start)
    v=below_interval(relative[2:],velocity[2:],vertical,end-start)
    if h is None or v is None:
        return None
    low,high=max(h[0],v[0]),min(h[1],v[1])
    return (start+low,start+high) if low <= high+1e-9 else None


def segments(path, horizon):
    points,times=path["points"],path["timesSeconds"]
    result=[(tuple(a),tuple(b),ta,tb) for a,b,ta,tb in zip(points,points[1:],times,times[1:])]
    if times[-1] < horizon and not path.get("missionActiveOnly",False):
        result.append((tuple(points[-1]),tuple(points[-1]),times[-1],horizon))
    return result


def first_conflict(paths,horizon,horizontal,vertical):
    ids=sorted(paths)
    earliest=None
    for i,uid in enumerate(ids):
        a=segments(paths[uid],horizon)
        for vid in ids[i+1:]:
            b=segments(paths[vid],horizon)
            ia=ib=0
            while ia<len(a) and ib<len(b):
                interval=conflict_interval(a[ia],b[ib],horizontal,vertical)
                if interval and (earliest is None or interval[0]<earliest[0]):
                    earliest=(interval[0],uid,vid,a[ia],b[ib])
                end_a,end_b=a[ia][3],b[ib][3]
                if end_a<=end_b+1e-9: ia+=1
                if end_b<=end_a+1e-9: ib+=1
    return earliest
