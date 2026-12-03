package cn.yingku.personal;

import org.junit.jupiter.api.Test;

class PersonalFeatureTests {
    @Test void domainAndJdbcContracts() throws Exception { PersonalFeatureFixture.runAll(); }
}
