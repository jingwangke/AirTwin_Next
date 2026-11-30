package com.airtwin.web.airtwin;

import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Function;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.*;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import com.airtwin.web.airtwin.mapper.AirTwinJobMapper;
import com.airtwin.web.airtwin.mapper.AirTwinAgentMapper;

/** Real MySQL, disposable schema only. Uses the production MyBatis statements, never an in-memory DB. */
public final class QueueConcurrencyCheck {
    static SqlSessionFactory factory;
    static String url,password;
    static int checks;
    static final String PROJECT=UUID.randomUUID().toString(),SCENE=UUID.randomUUID().toString();
    static Connection connection() throws SQLException {
        var c=DriverManager.getConnection(url,System.getenv("CONCURRENCY_DB_USER"),password);
        c.setTransactionIsolation(Connection.TRANSACTION_READ_COMMITTED);c.setAutoCommit(false);return c;
    }
    static SqlSession session() throws SQLException {return factory.openSession(connection());}
    static <T> T tx(Function<AirTwinJobMapper,T> task) throws Exception {
        try(var s=session()){T value=task.apply(s.getMapper(AirTwinJobMapper.class));s.commit();return value;}
    }
    static void sql(String text) throws Exception {try(var c=connection();var s=c.createStatement()){s.execute(text);c.commit();}}
    static void check(boolean ok,String text){if(!ok)throw new AssertionError(text);checks++;System.out.println("PASS "+text);}
    static <T> List<T> parallel(int count,Callable<T> task) throws Exception {
        var pool=Executors.newFixedThreadPool(8);var start=new CountDownLatch(1);var jobs=new ArrayList<Future<T>>();var durations=Collections.synchronizedList(new ArrayList<Double>());
        try{for(int i=0;i<count;i++)jobs.add(pool.submit(()->{start.await();long began=System.nanoTime();try{return task.call();}finally{durations.add((System.nanoTime()-began)/1000000.0);}}));start.countDown();var result=new ArrayList<T>();for(var job:jobs)result.add(job.get(30,TimeUnit.SECONDS));var sorted=durations.stream().sorted().toList();System.out.printf(java.util.Locale.ROOT,"fixture batch: tasks=%d threads=8 p50Ms=%.2f p95Ms=%.2f maxMs=%.2f%n",count,sorted.get(sorted.size()/2),sorted.get(Math.min(sorted.size()-1,(int)Math.ceil(sorted.size()*.95)-1)),sorted.get(sorted.size()-1));return result;}
        finally{pool.shutdownNow();pool.awaitTermination(5,TimeUnit.SECONDS);}
    }
    static String insert(AirTwinJobMapper m,String key){String id=UUID.randomUUID().toString();m.insertJob(id,PROJECT,SCENE,1,1,"VALIDATE_SCENE","{}",key,false,null,1);return id;}
    public static void main(String[] args) throws Exception {
        url=System.getenv("CONCURRENCY_JDBC_URL");password=System.getenv("MYSQL_PASSWORD");
        if(url==null||!url.matches("jdbc:mysql://mysql:3306/at_concurrency_[a-f0-9]+\\?.*"))throw new IllegalArgumentException("Disposable schema required");
        var cfg=new Configuration();cfg.setEnvironment(new Environment("fixture",new JdbcTransactionFactory(),new org.apache.ibatis.datasource.unpooled.UnpooledDataSource("com.mysql.cj.jdbc.Driver",url,System.getenv("CONCURRENCY_DB_USER"),password)));
        for(String name:List.of("Job","Agent","Capacity","Import","Budget")){String path="mapper/airtwin/AirTwin"+name+"Mapper.xml";try(var in=QueueConcurrencyCheck.class.getClassLoader().getResourceAsStream(path)){new XMLMapperBuilder(in,cfg,path,cfg.getSqlFragments()).parse();}}
        factory=new SqlSessionFactoryBuilder().build(cfg);
        sql("INSERT INTO sys_user(user_id,user_name,nick_name) VALUES(1,'fixture','fixture')");
        for(int i=0;i<32;i++)tx(m->insert(m,UUID.randomUUID().toString()));
        try(var held=session()){
            String locked=(String)held.getMapper(AirTwinJobMapper.class).lockNextJob(false).get(0).get("id");
            var other=Executors.newSingleThreadExecutor();
            try{String next=other.submit(()->tx(m->(String)m.lockNextJob(false).get(0).get("id"))).get(5,TimeUnit.SECONDS);check(!locked.equals(next),"SKIP LOCKED progresses while head row is held");}finally{other.shutdownNow();}
        }
        var claimed=parallel(32,()->{for(int retry=0;retry<200;retry++){String value=tx(m->{var row=m.lockNextJob(false);if(row.isEmpty())return "";String id=(String)row.get(0).get("id");m.startJob(UUID.randomUUID().toString(),id);return id;});if(!value.isEmpty())return value;Thread.sleep(5);}return "";});
        check(claimed.size()==32&&!claimed.contains("")&&new HashSet<>(claimed).size()==32,"8 concurrent claimers lease 32 jobs exactly once");
        String target=claimed.get(0);String old;
        // selectInput intentionally omits lease credentials; read only the synthetic lease from this fixture.
        try(var c=connection();var s=c.prepareStatement("SELECT lease_token FROM at_job WHERE id=?")){s.setString(1,target);try(var r=s.executeQuery()){r.next();old=r.getString(1);}}
        final String stale=old;
        sql("UPDATE at_job SET lease_until=DATE_SUB(CURRENT_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE id='"+target+"'");
        check(tx(m->m.lockLease(target,stale).isEmpty()),"Expired compute lease cannot write before reaping");
        String fresh=UUID.randomUUID().toString();tx(m->{m.retryExpired();m.startJob(fresh,target);return null;});
        check(tx(m->m.lockLease(target,stale).isEmpty()&&!m.lockLease(target,fresh).isEmpty()),"Old worker remains fenced after reassignment");
        tx(m->{m.cancelJob(target,PROJECT);var row=m.lockLease(target,fresh).get(0);check("CANCEL_REQUESTED".equals(row.get("state")),"Cancellation remains visible to the current lease");m.completeJob("CANCELLED",0,null,null,target);return null;});
        sql("DELETE FROM at_job");
        var quota=parallel(32,()->tx(m->{m.lockOwner(1);if(m.countOwnerActiveJobs(1)>=10)return false;insert(m,UUID.randomUUID().toString());return true;}));
        check(quota.stream().filter(Boolean::booleanValue).count()==10&&tx(m->m.countOwnerActiveJobs(1))==10,"32 concurrent admissions cannot exceed owner quota 10");
        sql("DELETE FROM at_job");
        var duplicate=parallel(32,()->tx(m->{m.lockOwner(1);var oldRows=m.selectByRequestKey(1,"same-request");return oldRows.isEmpty()?insert(m,"same-request"):(String)oldRows.get(0).get("id");}));
        check(new HashSet<>(duplicate).size()==1&&tx(m->m.countOwnerActiveJobs(1))==1,"32 identical request keys create one compute job");
        tx(m->{m.touchComputeWorker("worker-a",false);m.touchComputeWorker("worker-b",true);return null;});
        try(var held=session()){
            held.getMapper(AirTwinJobMapper.class).touchComputeWorker("worker-a",false);
            var pool=Executors.newSingleThreadExecutor();try{check(pool.submit(()->tx(m->m.touchComputeWorker("worker-b",true))).get(5,TimeUnit.SECONDS)>0,"Different workers do not share a heartbeat row lock");}finally{pool.shutdownNow();}
        }
        check(tx(m->m.countOnlineWorkers())==2&&tx(m->m.countOnlineRadioWorkers())==1,"Worker capacity counts reflect distinct live processes");
        for(int i=0;i<24;i++)try(var s=session()){s.getMapper(AirTwinAgentMapper.class).insert(UUID.randomUUID().toString(),1,PROJECT,null,null,"agent-"+i,"{}",UUID.randomUUID().toString(),1);s.commit();}
        var agents=parallel(24,()->{for(int retry=0;retry<200;retry++){try(var s=session()){var m=s.getMapper(AirTwinAgentMapper.class);var rows=m.next();if(!rows.isEmpty()){String id=(String)rows.get(0).get("id");m.claim(id,UUID.randomUUID().toString());s.commit();return id;}}Thread.sleep(5);}return "";});
        check(!agents.contains("")&&new HashSet<>(agents).size()==24,"8 concurrent Agent claimers lease 24 distinct runs");
        String agent=agents.get(0);
        String agentToken;
        try(var c=connection();var s=c.prepareStatement("SELECT lease_token FROM at_agent_run WHERE id=?")){s.setString(1,agent);try(var r=s.executeQuery()){r.next();agentToken=r.getString(1);}}
        sql("UPDATE at_agent_run SET lease_until=DATE_SUB(CURRENT_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE id='"+agent+"'");
        try(var s=session()){var m=s.getMapper(AirTwinAgentMapper.class);check(m.renew(agent,agentToken)==0&&m.leased(agent,agentToken).isEmpty(),"Agent expired lease cannot renew/checkpoint even with correct old token");m.reap();m.claim(agent,UUID.randomUUID().toString());check(m.leased(agent,agentToken).isEmpty(),"Agent old token remains fenced after reassignment");s.commit();}
        for(int i=0;i<5;i++)sql("INSERT INTO at_capacity_slot(lane,position) VALUES('COMPUTE',"+i+")");
        var admitted=parallel(32,()->{try(var session=session()){var jobs=session.getMapper(AirTwinJobMapper.class);var capacity=new CapacityService(session.getMapper(com.airtwin.web.airtwin.mapper.AirTwinCapacityMapper.class),5,1,1,1);String id=insert(jobs,UUID.randomUUID().toString());try{capacity.reserve("COMPUTE",id);session.commit();return id;}catch(com.airtwin.common.exception.ServiceException ex){if(!Integer.valueOf(429).equals(ex.getCode()))throw ex;return "";}}});
        var accepted=admitted.stream().filter(id->!id.isEmpty()).toList();check(accepted.size()==5,"32 capacity contenders cannot occupy more than five slots");
        String released=accepted.get(0);tx(m->{m.completeJob("SUCCEEDED",100,"{}",null,released);return null;});
        try(var session=session()){var m=session.getMapper(AirTwinJobMapper.class);String id=insert(m,"reuse-slot");new CapacityService(session.getMapper(com.airtwin.web.airtwin.mapper.AirTwinCapacityMapper.class),5,1,1,1).reserve("COMPUTE",id);session.commit();check(true,"Terminal job capacity can be safely reused");}
        var budgetResults=parallel(32,()->{try(var session=session()){var m=session.getMapper(com.airtwin.web.airtwin.mapper.AirTwinBudgetMapper.class);m.init(1,java.time.LocalDate.now(java.time.ZoneOffset.UTC));int ok=m.reserve(1,java.time.LocalDate.now(java.time.ZoneOffset.UTC),5,1000,100);session.commit();return ok;}});
        check(budgetResults.stream().mapToInt(Integer::intValue).sum()==5,"Daily model-call budget cannot be overspent by concurrent requests");
        sql("DELETE FROM at_agent_budget_day");
        try(var session=session()){var m=session.getMapper(com.airtwin.web.airtwin.mapper.AirTwinBudgetMapper.class);var budgets=new AgentBudgetService(m,5,1000,100);var run=Map.<String,Object>of("id",UUID.randomUUID().toString(),"owner_id",1);var begin=Map.<String,Object>of("kind","model_call","status","RUNNING");budgets.record(run,0,1,begin);budgets.record(run,0,1,begin);var usage=budgets.usage(1);check(((Number)usage.get("calls")).intValue()==1&&((Number)usage.get("tokens")).intValue()==100,"Checkpoint replay reserves budget exactly once");var end=Map.<String,Object>of("kind","model_call","status","SUCCEEDED","tokensKnown",true,"promptTokens",8,"completionTokens",2);budgets.record(run,0,1,end);budgets.record(run,0,1,end);check(((Number)budgets.usage(1).get("tokens")).intValue()==10,"Known usage settles reservation once without double refunds");session.commit();}
        try(var session=session()){var m=session.getMapper(com.airtwin.web.airtwin.mapper.AirTwinImportMapper.class);String id=UUID.randomUUID().toString();m.insert(id,PROJECT,1,"expired-import","fixture.zip",100);m.queued(id,"0".repeat(64));m.claim(id,UUID.randomUUID().toString());session.commit();sql("UPDATE at_asset_import SET lease_until=DATE_SUB(CURRENT_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE id='"+id+"'");m.reap();session.commit();check("QUEUED".equals(m.internal(id).get(0).get("state")),"Interrupted import is requeued from durable source");}
        System.out.println("Real MySQL concurrency checks passed: "+checks+" (8 threads, isolated schema)");
    }
}
