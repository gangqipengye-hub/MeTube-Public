package cn.yingku.personal;

import javax.sql.DataSource;
import java.lang.reflect.*;
import java.sql.*;
import java.util.*;

/** Ordered JDBC contract fixture. It deliberately does not simulate SQL execution or locking. */
final class PersonalJdbcFixture {
    record Step(String prefix, String required, List<Object> parameters, List<List<Object>> rows,
                Integer updated, Long generated, List<List<Object>> batch, int[] counts, boolean fail) {
        Step requiring(String text) { return new Step(prefix,text,parameters,rows,updated,generated,batch,counts,fail); }
    }
    static List<Object> params(Object... values) { return Arrays.asList(values); }
    @SafeVarargs static List<List<Object>> rows(List<Object>... values) { return List.of(values); }
    static Step query(String prefix,List<Object> args,List<List<Object>> rows) {
        return new Step(prefix,"",args,rows,null,null,null,null,false);
    }
    static Step write(String prefix,List<Object> args,int updated) {
        return new Step(prefix,"",args,null,updated,null,null,null,false);
    }
    static Step insert(String prefix,List<Object> args,long generated) {
        return new Step(prefix,"",args,null,1,generated,null,null,false);
    }
    static Step batch(String prefix,List<List<Object>> values,int... counts) {
        return new Step(prefix,"",List.of(),null,null,null,values,counts,false);
    }
    static Step failure(String prefix,List<Object> args) {
        return new Step(prefix,"",args,null,null,null,null,null,true);
    }
    static void equal(Object expected,Object actual) {
        if(!Objects.deepEquals(expected,actual))throw new AssertionError("Mismatch: expected "+expected+", actual "+actual);
    }
    static void equalParams(List<Object> expected,List<Object> actual) {
        equal(expected.size(),actual.size());
        for(int i=0;i<expected.size();i++)equal(expected.get(i),actual.get(i));
    }
    static <T> T proxy(Class<T> type, InvocationHandler handler) {
        return type.cast(Proxy.newProxyInstance(type.getClassLoader(),new Class<?>[]{type},handler));
    }
    final Deque<Step> pending;
    int commits,rollbacks,connections,statements,resultSets;
    int isolation;
    boolean readOnly,autoCommit=true,closed,failCommit,failRollback;
    PersonalJdbcFixture(Step... steps){ pending=new ArrayDeque<>(Arrays.asList(steps)); }
    DataSource source(){return proxy(DataSource.class,(o,m,a)->{
        if(m.getName().equals("getConnection")){connections++;return connection();}
        throw new AssertionError("Unexpected DataSource operation "+m.getName());
    });}
    Connection connection(){return proxy(Connection.class,(o,m,a)->switch(m.getName()){
        case "setReadOnly" -> {readOnly=(boolean)a[0];yield null;}
        case "setTransactionIsolation" -> {isolation=(int)a[0];yield null;}
        case "setAutoCommit" -> {autoCommit=(boolean)a[0];yield null;}
        case "prepareStatement" -> statement((String)a[0],a.length>1?(int)a[1]:null);
        case "commit" -> {equal(false,autoCommit);if(failCommit)throw new SQLException("commit fixture");commits++;yield null;}
        case "rollback" -> {rollbacks++;if(failRollback)throw new SQLException("rollback fixture");yield null;}
        case "close" -> {equal(false,closed);closed=true;yield null;}
        default -> throw new AssertionError("Unexpected Connection operation "+m.getName());
    });}
    PreparedStatement statement(String sql,Integer generatedFlag){
        Step step=pending.poll();
        if(step==null||!sql.startsWith(step.prefix())||!sql.contains(step.required()))throw new AssertionError("Unexpected SQL: "+sql);
        if(step.generated()!=null)equal(Statement.RETURN_GENERATED_KEYS,generatedFlag);
        if(sql.startsWith("SELECT")&&readOnly&&sql.contains("FOR UPDATE"))throw new AssertionError("Read-only query attempted a lock");
        if(!sql.startsWith("SELECT")&&readOnly)throw new AssertionError("Read-only query attempted a write");
        statements++;
        var args=new TreeMap<Integer,Object>();var batches=new ArrayList<List<Object>>();
        boolean[] timeout={false},closed={false};
        return proxy(PreparedStatement.class,(o,m,a)->switch(m.getName()){
            case "setQueryTimeout" -> {equal(5,a[0]);timeout[0]=true;yield null;}
            case "setObject","setLong","setString","setInt","setBytes" -> {args.put((int)a[0],a[1]);yield null;}
            case "addBatch" -> {batches.add(new ArrayList<>(args.values()));yield null;}
            case "executeQuery" -> {equal(true,timeout[0]);equalParams(step.parameters(),new ArrayList<>(args.values()));if(step.fail())throw new SQLException("query fixture");yield result(step.rows());}
            case "executeUpdate" -> {equal(true,timeout[0]);equalParams(step.parameters(),new ArrayList<>(args.values()));if(step.fail())throw new SQLException("write fixture");yield step.updated();}
            case "executeBatch" -> {equal(true,timeout[0]);equal(step.batch().size(),batches.size());for(int i=0;i<batches.size();i++)equalParams(step.batch().get(i),batches.get(i));yield step.counts();}
            case "getGeneratedKeys" -> result(rows(params(step.generated())));
            case "close" -> {equal(false,closed[0]);closed[0]=true;statements--;yield null;}
            default -> throw new AssertionError("Unexpected PreparedStatement operation "+m.getName());
        });
    }
    ResultSet result(List<List<Object>> rows){
        resultSets++;int[] at={-1};boolean[] lastNull={false},closed={false};
        return proxy(ResultSet.class,(o,m,a)->{
            String name=m.getName();
            if(name.equals("next"))return ++at[0]<rows.size();
            if(name.equals("close")){equal(false,closed[0]);closed[0]=true;resultSets--;return null;}
            if(name.equals("wasNull"))return lastNull[0];
            Object value=rows.get(at[0]).get((int)a[0]-1);lastNull[0]=value==null;
            return switch(name){
                case "getLong" -> value==null?0L:((Number)value).longValue();
                case "getInt" -> value==null?0:((Number)value).intValue();
                case "getBoolean" -> value==null?false:(Boolean)value;
                case "getDouble" -> value==null?0d:((Number)value).doubleValue();
                case "getString" -> (String)value;
                case "getDate" -> (java.sql.Date)value;
                case "getBytes" -> (byte[])value;
                default -> throw new AssertionError("Unexpected ResultSet operation "+name);
            };
        });
    }
    void finish(boolean success){
        equal(0,pending.size());equal(success?1:0,commits);equal(success?0:1,rollbacks);
        equal(1,connections);equal(true,closed);equal(false,autoCommit);equal(0,statements);equal(0,resultSets);
        equal(Connection.TRANSACTION_REPEATABLE_READ,isolation);
    }
}
