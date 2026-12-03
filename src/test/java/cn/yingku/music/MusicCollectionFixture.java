package cn.yingku.music;

import javax.sql.DataSource;
import java.lang.reflect.*;
import java.sql.*;
import java.util.*;
import static cn.yingku.music.MusicCollections.*;

/** JDK-only scripted JDBC fixture. SQL engine semantics still require MySQL integration. */
public final class MusicCollectionFixture {
    private static int passed;
    @FunctionalInterface interface Check { void run() throws Exception; }
    static void check(String name, Check test) throws Exception { test.run(); passed++; System.out.println("PASS: " + name); }
    static void eq(Object expected, Object actual) { if (!Objects.equals(expected,actual)) throw new AssertionError("Expected " + expected + ", actual " + actual); }
    static void reject(int status, Check test) throws Exception {
        try { test.run(); throw new AssertionError("Expected rejection"); }
        catch (Rejected e) { eq(status,e.status); }
    }
    static void sqlFailure(Check test) throws Exception {
        try { test.run(); throw new AssertionError("Expected SQL failure"); } catch (SQLException expected) {}
    }
    @SuppressWarnings("unchecked") static <T> T proxy(Class<T> type, InvocationHandler handler) {
        return (T)Proxy.newProxyInstance(type.getClassLoader(),new Class<?>[]{type},handler);
    }
    record Plan(String sqlPrefix, List<Object> params, List<List<Object>> rows, Integer count,
                List<List<Object>> batch, int[] batchResults, Long generated, boolean fail) {}
    static Plan query(String sql,List<Object> params,List<List<Object>> rows) {return new Plan(sql,params,rows,null,null,null,null,false);}
    static Plan write(String sql,List<Object> params,int count) {return new Plan(sql,params,null,count,null,null,null,false);}
    static Plan batch(List<List<Object>> values,int... counts) {return new Plan("INSERT INTO music_collection_item",List.of(),null,null,values,counts,null,false);}
    static Plan insert(List<Object> values,long generated) {return new Plan("INSERT INTO music_collection(owner_id",values,null,1,null,null,generated,false);}
    static Plan fail(String sql,List<Object> params) {return new Plan(sql,params,null,null,null,null,null,true);}
    static final class DB {
        final Deque<Plan> plans=new ArrayDeque<>();
        int commits,rollbacks,closedConnections,openStatements,openResults;
        boolean readOnly,autoCommit=true; int isolation;
        DB(Plan... list){plans.addAll(Arrays.asList(list));}
        MusicCollectionStore store(){return new MusicCollectionStore(proxy(DataSource.class,(o,m,a)->{
            if(m.getName().equals("getConnection"))return connection();
            throw new AssertionError(m.getName());
        }));}
        Connection connection(){return proxy(Connection.class,(o,m,a)->switch(m.getName()){
            case "setReadOnly" -> {readOnly=(boolean)a[0];yield null;}
            case "setTransactionIsolation" -> {isolation=(int)a[0];yield null;}
            case "setAutoCommit" -> {autoCommit=(boolean)a[0];yield null;}
            case "prepareStatement" -> statement((String)a[0]);
            case "commit" -> {if(autoCommit)throw new AssertionError("Auto commit active");commits++;yield null;}
            case "rollback" -> {rollbacks++;yield null;}
            case "close" -> {closedConnections++;yield null;}
            default -> throw new AssertionError(m.getName());
        });}
        ResultSet result(List<List<Object>> rows){
            openResults++; int[] index={-1};
            return proxy(ResultSet.class,(o,m,a)->switch(m.getName()){
                case "next" -> ++index[0]<rows.size();
                case "getLong" -> ((Number)rows.get(index[0]).get((int)a[0]-1)).longValue();
                case "getInt" -> ((Number)rows.get(index[0]).get((int)a[0]-1)).intValue();
                case "getString" -> (String)rows.get(index[0]).get((int)a[0]-1);
                case "close" -> {openResults--;yield null;}
                default -> throw new AssertionError(m.getName());
            });
        }
        PreparedStatement statement(String sql){
            Plan p=plans.poll();if(p==null||!sql.startsWith(p.sqlPrefix()))throw new AssertionError("Unexpected SQL: "+sql);
            if(sql.contains("WHERE id=? AND owner_id=?")&&!sql.contains("SELECT name")&&!sql.contains("revision=?"))throw new AssertionError("Missing version predicate");
            openStatements++;var args=new TreeMap<Integer,Object>();var batches=new ArrayList<List<Object>>();
            return proxy(PreparedStatement.class,(o,m,a)->switch(m.getName()){
                case "setQueryTimeout" -> {eq(5,a[0]);yield null;}
                case "setObject","setLong","setString","setInt" -> {args.put((int)a[0],a[1]);yield null;}
                case "addBatch" -> {batches.add(List.copyOf(args.values()));yield null;}
                case "executeQuery" -> {eq(p.params(),List.copyOf(args.values()));if(p.fail())throw new SQLException("fixture");yield result(p.rows());}
                case "executeUpdate" -> {eq(p.params(),List.copyOf(args.values()));if(p.fail())throw new SQLException("fixture");yield p.count();}
                case "executeBatch" -> {eq(p.batch(),batches);yield p.batchResults();}
                case "getGeneratedKeys" -> result(List.of(List.of(p.generated())));
                case "close" -> {openStatements--;yield null;}
                default -> throw new AssertionError(m.getName());
            });
        }
        void finish(boolean success){eq(0,plans.size());eq(success?1:0,commits);eq(success?0:1,rollbacks);eq(1,closedConnections);eq(0,openStatements);eq(0,openResults);eq(Connection.TRANSACTION_REPEATABLE_READ,isolation);}
    }
    static final long OWNER=4, COLLECTION=7;
    static List<Object> p(Object... args){return List.of(args);}
    @SafeVarargs static List<List<Object>> rows(List<Object>... r){return List.of(r);}
    static Plan owner(){return query("SELECT id FROM `user` WHERE id=? AND enabled=TRUE FOR UPDATE",p(OWNER),rows(p(OWNER)));}
    static Plan header(long revision){return query("SELECT name,description,revision FROM music_collection WHERE id=? AND owner_id=?",p(COLLECTION,OWNER),rows(p("Mix","",revision)));}
    static Plan tracks(long... ids){return query("SELECT m.id,m.title,m.artist,u.username,m.file_size",p(COLLECTION),Arrays.stream(ids).mapToObj(x->p(x,"Track "+x,"Artist","Uploader",42L)).toList());}
    static Detail detail(long revision,long... ids){return new Detail(COLLECTION,"Mix","",revision,Arrays.stream(ids).mapToObj(x->new Track(x,"Track","","",0)).toList());}
    public static void runAll() throws Exception {
        passed=0;
        check("trim and preserve order",()->eq(new Input("Mix","notes",List.of(8L,2L)),normalize(new Input(" Mix "," notes ",List.of(8L,2L)))));
        check("blank name rejected",()->reject(400,()->normalize(new Input(" ","",List.of()))));
        check("long name rejected",()->reject(400,()->normalize(new Input("a".repeat(81),"",List.of()))));
        check("control rejected",()->reject(400,()->normalize(new Input("a\nb","",List.of()))));
        check("duplicate rejected",()->reject(400,()->ids(List.of(1L,1L))));
        check("unsafe ID rejected",()->reject(400,()->id(MAX_ID+1)));
        check("null ID rejected",()->reject(400,()->ids(Arrays.asList(1L,null))));
        check("quota boundary",()->{var data=new ArrayList<Long>();for(long i=1;i<=500;i++)data.add(i);eq(500,ids(data).size());data.add(501L);reject(400,()->ids(data));});
        check("stale revision",()->reject(409,()->requireCurrent(detail(2,1,2),1,List.of(1L,2L))));
        check("cascading track deletion changes membership without revision",()->reject(409,()->requireCurrent(detail(1,1),1,List.of(1L,2L))));
        check("changed order rejected",()->reject(409,()->requireCurrent(detail(1,2,1),1,List.of(1L,2L))));
        check("revision overflow",()->reject(409,()->nextRevision(MAX_ID)));
        check("detail immutable",()->{try{detail(1,1).tracks().clear();throw new AssertionError();}catch(UnsupportedOperationException expected){}});
        check("read list owner bound and read-only transaction",()->{DB db=new DB(query("SELECT p.id,p.name",p(OWNER),rows(p(COLLECTION,"Mix","",2L,3))));eq(3,db.store().list(OWNER).get(0).count());eq(true,db.readOnly);db.finish(true);});
        check("detail ordered and owner scoped",()->{DB db=new DB(header(3),tracks(9,2));eq(List.of(9L,2L),db.store().get(OWNER,COLLECTION).trackIds());db.finish(true);});
        check("other owner receives 404",()->{DB db=new DB(query("SELECT name,description,revision",p(COLLECTION,OWNER),List.of()));reject(404,()->db.store().get(OWNER,COLLECTION));db.finish(false);});
        check("create serializes owner and inserts ordered batch",()->{DB db=new DB(owner(),query("SELECT id FROM music_collection",p(OWNER),List.of()),query("SELECT id FROM music WHERE id IN (?,?)",p(9L,2L),rows(p(2L),p(9L))),insert(p(OWNER,"Mix",""),COLLECTION),write("DELETE FROM music_collection_item",p(COLLECTION),0),batch(rows(p(COLLECTION,9L,0),p(COLLECTION,2L,1)),1,1),header(1),tracks(9,2));eq(List.of(9L,2L),db.store().create(OWNER,new Input("Mix","",List.of(9L,2L))).trackIds());eq(false,db.readOnly);db.finish(true);});
        check("create nonexistent music rolls back",()->{DB db=new DB(owner(),query("SELECT id FROM music_collection",p(OWNER),List.of()),query("SELECT id FROM music WHERE id IN (?)",p(9L),List.of()));reject(409,()->db.store().create(OWNER,new Input("Mix","",List.of(9L))));db.finish(false);});
        check("collection count cap before insert",()->{var existing=new ArrayList<List<Object>>();for(long i=1;i<=100;i++)existing.add(p(i));DB db=new DB(owner(),query("SELECT id FROM music_collection",p(OWNER),existing));reject(409,()->db.store().create(OWNER,new Input("Mix","",List.of())));db.finish(false);});
        check("disabled account write rejected",()->{DB db=new DB(query("SELECT id FROM `user`",p(OWNER),List.of()));reject(401,()->db.store().create(OWNER,new Input("Mix","",List.of())));db.finish(false);});
        check("update with ordered revision",()->{DB db=new DB(owner(),header(1),tracks(1,2),query("SELECT id FROM music WHERE id IN (?,?)",p(2L,1L),rows(p(1L),p(2L))),write("UPDATE music_collection",p("Mix","",2L,COLLECTION,OWNER,1L),1),write("DELETE FROM music_collection_item",p(COLLECTION),2),batch(rows(p(COLLECTION,2L,0),p(COLLECTION,1L,1)),1,1),header(2),tracks(2,1));eq(List.of(2L,1L),db.store().update(OWNER,COLLECTION,new Edit(1L,List.of(1L,2L),"Mix","",List.of(2L,1L))).trackIds());db.finish(true);});
        check("update stale after cascade no write",()->{DB db=new DB(owner(),header(1),tracks(1));reject(409,()->db.store().update(OWNER,COLLECTION,new Edit(1L,List.of(1L,2L),"Mix","",List.of(1L))));db.finish(false);});
        check("batch failure rolls back metadata and items",()->{DB db=new DB(owner(),header(1),tracks(1),query("SELECT id FROM music WHERE id IN (?)",p(2L),rows(p(2L))),write("UPDATE music_collection",p("Mix","",2L,COLLECTION,OWNER,1L),1),write("DELETE FROM music_collection_item",p(COLLECTION),1),batch(rows(p(COLLECTION,2L,0)),Statement.EXECUTE_FAILED));sqlFailure(()->db.store().update(OWNER,COLLECTION,new Edit(1L,List.of(1L),"Mix","",List.of(2L))));db.finish(false);});
        check("delete only collection metadata",()->{DB db=new DB(owner(),header(3),tracks(1),write("DELETE FROM music_collection WHERE id=? AND owner_id=? AND revision=?",p(COLLECTION,OWNER,3L),1));db.store().delete(OWNER,COLLECTION,new Delete(3L,List.of(1L)));db.finish(true);});
        check("delete stale protected",()->{DB db=new DB(owner(),header(4),tracks(1));reject(409,()->db.store().delete(OWNER,COLLECTION,new Delete(3L,List.of(1L))));db.finish(false);});
        check("SQL failure closes resources and rolls back",()->{DB db=new DB(fail("SELECT p.id,p.name",p(OWNER)));sqlFailure(()->db.store().list(OWNER));db.finish(false);});
        System.out.println("Music collection fixture groups passed: "+passed);
    }
    public static void main(String[] args)throws Exception{runAll();}
}
