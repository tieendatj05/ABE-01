package com.medabe.storage.domain;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Repository cua he agent (phai nam trong package domain vi StorageApplication chi quet package nay). */
public final class AgentRepos {
    private AgentRepos() {}

    public interface Logs extends JpaRepository<AgentLog, Long> {
        List<AgentLog> findTop150ByOrderByIdDesc();
        long countByAgentAndDecision(String agent, String decision);
        long countByDetail(String detail);
        long countByAgentAndActionAndDecisionAndTsAfter(String agent, String action, String decision, Instant after);
        long countByAgentAndActionAndDecision(String agent, String action, String decision);
        long countByActionAndDecisionAndTsAfter(String action, String decision, Instant after);
        @Query("select coalesce(sum(l.tokensIn), 0) from AgentLog l where l.ts > :after") long tokensInSince(@Param("after") Instant after);
        @Query("select coalesce(sum(l.tokensOut), 0) from AgentLog l where l.ts > :after") long tokensOutSince(@Param("after") Instant after);
    }
    public interface Incidents extends JpaRepository<AgentIncident, Long> {
        Optional<AgentIncident> findFirstByKindAndSubjectAndStatusOrderByIdDesc(String kind, String subject, String status);
        List<AgentIncident> findTop100ByOrderByUpdatedAtDesc();
        long countByKind(String kind);
    }
    public interface Proposals extends JpaRepository<AgentProposal, Long> {
        List<AgentProposal> findByStatus(String status);
        List<AgentProposal> findTop100ByOrderByIdDesc();
        List<AgentProposal> findByActionCodeAndTargetAndCreatedAtAfter(String actionCode, String target, Instant after);
    }
    public interface Bans extends JpaRepository<WebBan, String> {}
}
