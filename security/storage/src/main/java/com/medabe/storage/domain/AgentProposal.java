package com.medabe.storage.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

/** Hanh dong agent DE XUAT, cho nguoi phe duyet. Khong co gi duoc thuc thi khi status con CHO_DUYET. */
@Entity
@Table(name = "agent_proposals")
public class AgentProposal {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    public Long incidentId;
    public Instant createdAt;
    public Instant expiresAt;
    public String proposedBy;
    public String actionCode;
    @Column(length = 300) public String target;
    @Column(length = 300) public String param;
    @Column(length = 1000) public String reason;
    public String status;                  // CHO_DUYET | DA_THUC_HIEN | TU_CHOI | HET_HAN | LOI
    public String decidedBy;
    public Instant decidedAt;
    @Column(length = 500) public String note;
    @Column(length = 1000) public String outcome;
}
