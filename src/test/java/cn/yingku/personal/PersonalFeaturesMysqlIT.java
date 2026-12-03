package cn.yingku.personal;

import org.junit.jupiter.api.Test;

/** Not part of default unit tests. Run explicitly against a disposable loopback MySQL server. */
class PersonalFeaturesMysqlIT {
    @Test void actualMysqlMigrationsAndTransactions() throws Exception {
        PersonalFeaturesMysqlFixture.runAll();
    }
}
